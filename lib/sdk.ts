'use client';
/**
 * The single SDK exception. Money-market writes (supply, borrow, withdraw,
 * repay) and SODA staking have no HTTP endpoint, so they go through
 * @sodax/sdk@2.4.0. Everything else in the terminal is the HTTP API.
 *
 * The hub-wallet lookup lives here too: a user's money-market position and
 * intent history are indexed under the hub wallet the SDK derives from
 * (spoke chain, spoke address), and that derivation is a contract read on
 * Sonic that the API does not expose.
 *
 * Loaded on demand so the trading screens never pay for it.
 */
import type { Sodax } from '@sodax/sdk';

let instance: Promise<Sodax> | null = null;

export function getSodax(): Promise<Sodax> {
  if (!instance) {
    instance = import('@sodax/sdk').then(m => new m.Sodax());
  }
  return instance;
}

export async function hubWalletFor(address: string, chainKey: string): Promise<string> {
  const sodax = await getSodax();
  // SpokeChainKey is a string-literal union; the registry hands us live keys.
  return sodax.hubProvider.getUserHubWalletAddress(address, chainKey as Parameters<Sodax['hubProvider']['getUserHubWalletAddress']>[1]);
}

/** A Result from the SDK, flattened to a message the UI can print. */
export function sdkError(e: unknown): string {
  if (!e) return 'Unknown error.';
  if (e instanceof Error) return e.message.split('\n')[0].slice(0, 200);
  if (typeof e === 'object' && 'message' in (e as object)) return String((e as { message: unknown }).message).slice(0, 200);
  return String(e).slice(0, 200);
}

/* ------------------------------------------------------------ money market */

export type MMAction = 'supply' | 'borrow' | 'withdraw' | 'repay';

type AnyResult<T = unknown> = { ok: true; value: T } | { ok: false; error: unknown };

/**
 * One money-market action through the SDK: allowance, approve if short, then
 * the action itself (spoke tx, relay, hub execution). Returns the spoke tx hash.
 */
export async function runMoneyMarket(args: {
  action: MMAction;
  srcChainKey: string;
  srcAddress: string;
  token: string;
  amount: bigint;
  walletProvider: unknown;
  onStep: (s: 'allowance' | 'approve' | 'execute') => void;
}): Promise<string> {
  const sodax = await getSodax();
  const mm = sodax.moneyMarket as unknown as Record<string, (p: unknown) => Promise<AnyResult>>;
  const params = {
    srcChainKey: args.srcChainKey,
    srcAddress: args.srcAddress,
    token: args.token,
    amount: args.amount,
    action: args.action,
  };

  if (args.action === 'supply' || args.action === 'repay') {
    args.onStep('allowance');
    const allowed = await mm.isAllowanceValid({ params });
    if (!allowed.ok) throw new Error(sdkError(allowed.error));
    if (!allowed.value) {
      args.onStep('approve');
      const approved = await mm.approve({ params, raw: false, walletProvider: args.walletProvider });
      if (!approved.ok) throw new Error(sdkError(approved.error));
    }
  }

  args.onStep('execute');
  const res = await mm[args.action]({ params, raw: false, walletProvider: args.walletProvider });
  if (!res.ok) throw new Error(sdkError(res.error));
  return firstHash(res.value);
}

function firstHash(v: unknown): string {
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return String(v[0]);
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    for (const k of ['srcTxHash', 'spokeTxHash', 'txHash', 'hubTxHash']) if (typeof o[k] === 'string') return o[k] as string;
    if (Array.isArray(o.txHashes)) return String(o.txHashes[0]);
  }
  return '';
}

/* ----------------------------------------------------------------- staking */

export type StakingSnapshot = {
  totalStaked: bigint;
  totalUnderlying: bigint;
  userXSoda: bigint;
  userUnderlying: bigint;
  unstaking: { requestId: bigint; amount: bigint; claimable: bigint; penaltyPct: number; startTime: bigint }[];
};

export async function stakingSnapshot(srcAddress: string, srcChainKey: string): Promise<StakingSnapshot> {
  const sodax = await getSodax();
  const st = sodax.staking as unknown as Record<string, (...a: unknown[]) => Promise<AnyResult<Record<string, unknown>>>>;
  const [info, unst] = await Promise.all([
    st.getStakingInfoFromSpoke(srcAddress, srcChainKey),
    st.getUnstakingInfoWithPenalty(srcAddress, srcChainKey),
  ]);
  if (!info.ok) throw new Error(sdkError(info.error));
  const i = info.value as { totalStaked: bigint; totalUnderlying: bigint; userXSodaBalance: bigint; userUnderlying: bigint };
  const reqs = unst.ok ? ((unst.value as { requestsWithPenalty?: unknown[] }).requestsWithPenalty ?? []) : [];
  return {
    totalStaked: i.totalStaked,
    totalUnderlying: i.totalUnderlying,
    userXSoda: i.userXSodaBalance,
    userUnderlying: i.userUnderlying,
    unstaking: (reqs as Record<string, unknown>[]).map((r, idx) => {
      const req = (r.request ?? r) as Record<string, unknown>;
      return {
        requestId: BigInt(String(r.id ?? req.id ?? idx)),
        amount: BigInt(String(req.amount ?? 0)),
        claimable: BigInt(String(r.claimableAmount ?? 0)),
        penaltyPct: Number(r.penaltyPercentage ?? 0),
        startTime: BigInt(String(req.startTime ?? 0)),
      };
    }),
  };
}

export async function runStaking(args: {
  action: 'stake' | 'unstake' | 'claim';
  srcChainKey: string;
  srcAddress: string;
  amount: bigint;
  requestId?: bigint;
  walletProvider: unknown;
  onStep: (s: 'allowance' | 'approve' | 'execute') => void;
}): Promise<string> {
  const sodax = await getSodax();
  const st = sodax.staking as unknown as Record<string, (...a: unknown[]) => Promise<AnyResult>>;
  let params: Record<string, unknown>;
  if (args.action === 'stake') {
    const ratio = await st.getStakeRatio(args.amount);
    if (!ratio.ok) throw new Error(sdkError(ratio.error));
    const [xSoda] = ratio.value as [bigint, bigint];
    // 0.5% floor on the xSODA received.
    params = { srcChainKey: args.srcChainKey, srcAddress: args.srcAddress, amount: args.amount, minReceive: (xSoda * 995n) / 1000n, action: 'stake' };
  } else if (args.action === 'unstake') {
    params = { srcChainKey: args.srcChainKey, srcAddress: args.srcAddress, amount: args.amount, action: 'unstake' };
  } else {
    params = { srcChainKey: args.srcChainKey, srcAddress: args.srcAddress, amount: args.amount, requestId: args.requestId ?? 0n, action: 'claim' };
  }
  if (args.action !== 'claim') {
    args.onStep('allowance');
    const allowed = await st.isAllowanceValid({ params, raw: false, walletProvider: args.walletProvider });
    if (allowed.ok && allowed.value === false) {
      args.onStep('approve');
      const approved = await st.approve({ params, raw: false, walletProvider: args.walletProvider });
      if (!approved.ok) throw new Error(sdkError(approved.error));
    }
  }
  args.onStep('execute');
  const res = await st[args.action]({ params, raw: false, walletProvider: args.walletProvider });
  if (!res.ok) throw new Error(sdkError(res.error));
  return firstHash(res.value);
}
