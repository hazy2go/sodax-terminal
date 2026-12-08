/**
 * Intent lifecycle over the SODAX HTTP API.
 *
 *   POST quote                 exact_input only, partner fee added by our proxy
 *   POST allowance/check       EVM/Stellar allowance + both release recipients
 *   POST approve               { tx, resetTx? } when the allowance is short
 *   POST intents | limit-orders | leverage-yield intents/deposit | intents/withdraw   { tx, intent, relayData }
 *   the wallet signs and broadcasts tx on the source network
 *   POST submit-tx             hand the tx hash to the backend (idempotent)
 *   GET  submit-tx/status      poll until solved | failed
 *
 * Swaps, limit orders and leverage-vault deposits all ride this one machine;
 * only the build endpoint and a couple of field names differ.
 */
import { api, apiRetry, unwrap } from './api';
import { signAndBroadcast, walletErrorMessage } from './signer';
import type { ApiIntent, BuiltTx, ChainFamily, CreatedIntent } from './types';

export type IntentKind = 'swap' | 'limit' | 'vault' | 'vaultWithdraw';

export type Phase =
  | 'checking'
  | 'approving'
  | 'building'
  | 'signing'
  | 'submitting'
  | 'relaying'
  | 'filling'
  | 'open'
  | 'settled'
  | 'failed'
  | 'cancelled';

export const PHASE_LABEL: Record<Phase, string> = {
  checking: 'Checking allowance',
  approving: 'Approve in wallet',
  building: 'Building transaction',
  signing: 'Sign in wallet',
  submitting: 'Handing to SODAX',
  relaying: 'Relaying to hub',
  filling: 'Solver filling',
  open: 'Resting on book',
  settled: 'Filled',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

export type TrackedOrder = {
  id: string; // src tx hash
  kind: IntentKind;
  srcChainKey: string;
  walletAddress: string;
  pair: string;
  amountIn: string;
  minOut: string;
  createdAt: number;
  phase: Phase;
  intent: ApiIntent;
  relayData: string;
  fillTxHash?: string;
  message?: string;
};

const STORE = 'sodax-terminal:orders:v1';

export function loadOrders(): TrackedOrder[] {
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? '[]') as TrackedOrder[];
  } catch {
    return [];
  }
}

export function saveOrder(o: TrackedOrder) {
  try {
    const all = loadOrders().filter(x => x.id !== o.id);
    all.unshift(o);
    localStorage.setItem(STORE, JSON.stringify(all.slice(0, 60)));
    window.dispatchEvent(new Event('sodax-orders'));
  } catch {
    /* storage blocked: the order still proceeds */
  }
}

/* ------------------------------------------------------------------- quotes */

export async function quoteSwap(body: {
  tokenSrc: string;
  tokenSrcChainKey: string;
  tokenDst: string;
  tokenDstChainKey: string;
  amount: string;
}, signal?: AbortSignal): Promise<bigint> {
  const res = await api<{ quotedAmount: string }>('swaps/quote', {
    method: 'POST',
    body: { ...body, quoteType: 'exact_input' },
    signal,
  });
  return BigInt(res.quotedAmount);
}

export async function quoteVault(body: { vault: string; tokenSrc: string; tokenSrcChainKey: string; amount: string }, signal?: AbortSignal) {
  const res = await api<{ quotedAmount: string }>('leverage-yield/quote/deposit', {
    method: 'POST',
    body: { ...body, quoteType: 'exact_input' },
    signal,
  });
  return BigInt(res.quotedAmount);
}

/** Vault shares (18 decimals) to any token on any network. Withdraw quotes carry no partner fee. */
export async function quoteVaultWithdraw(
  body: { vault: string; srcChainKey: string; tokenDst: string; tokenDstChainKey: string; amount: string },
  signal?: AbortSignal,
) {
  const res = await api<{ quotedAmount: string }>('leverage-yield/quote/withdraw', {
    method: 'POST',
    body: { ...body, quoteType: 'exact_input' },
    signal,
  });
  return BigInt(res.quotedAmount);
}

export function humanQuoteError(e: unknown): string {
  const m = e instanceof Error ? e.message : '';
  if (/liquidity|no route|NO_ROUTE|not.*fill/i.test(m)) return 'No solver liquidity for this route right now.';
  if (/small|minimum|too low/i.test(m)) return 'Amount is below the minimum for this route.';
  if (/not supported|unsupported|invalid token/i.test(m)) return 'This pair is not supported.';
  if (/429|too many/i.test(m)) return 'Quoting too fast. Retrying shortly.';
  return m ? `Quote unavailable: ${m.slice(0, 140)}` : 'Quote unavailable.';
}

/* ---------------------------------------------------------------- execution */

export type ExecuteArgs = {
  kind: IntentKind;
  family: ChainFamily;
  provider: unknown;
  evmChainId: number | null;
  srcChainKey: string;
  srcAddress: string;
  pair: string;
  amountIn: string;
  minOut: string;
  /** Body for allowance/approve/build. Swap: CreateIntentParams. Vault: CreateDepositIntentParams. */
  params: Record<string, unknown>;
  onPhase: (p: Phase, extra?: Partial<TrackedOrder>) => void;
  signal?: AbortSignal;
};

const ROUTES: Record<IntentKind, { prefix: string; build: string; allowance: boolean; operation?: 'deposit' | 'withdraw' }> = {
  swap: { prefix: 'swaps', build: 'swaps/intents', allowance: true },
  limit: { prefix: 'swaps', build: 'swaps/limit-orders', allowance: true },
  vault: { prefix: 'leverage-yield', build: 'leverage-yield/intents/deposit', allowance: true, operation: 'deposit' },
  // Withdraw spends vault shares already on the hub: nothing to approve on the spoke.
  vaultWithdraw: { prefix: 'leverage-yield', build: 'leverage-yield/intents/withdraw', allowance: false, operation: 'withdraw' },
};

const prefixOf = (k: IntentKind) => ROUTES[k].prefix;
const operationOf = (k: IntentKind) => (ROUTES[k].operation ? { operation: ROUTES[k].operation } : {});

export async function executeIntent(a: ExecuteArgs): Promise<{ ok: true; order: TrackedOrder } | { ok: false; error: string }> {
  const r = ROUTES[a.kind];

  // 1. Allowance (and, for swaps, recipient readiness: trustlines and the like).
  if (r.allowance) try {
    a.onPhase('checking');
    const check = await api<{ valid: boolean; reason?: string; message?: string }>(`${r.prefix}/allowance/check`, {
      method: 'POST',
      body: a.params,
    });
    if (!check.valid) {
      if (check.reason && check.reason !== 'allowance-insufficient') {
        return { ok: false, error: check.message ?? `This trade cannot be delivered as built (${check.reason}).` };
      }
      a.onPhase('approving');
      const approval = await api<{ tx: BuiltTx; resetTx?: BuiltTx }>(`${r.prefix}/approve`, { method: 'POST', body: a.params });
      if (approval.resetTx) await signAndBroadcast(a.family, a.provider, approval.resetTx, { evmChainId: a.evmChainId });
      await signAndBroadcast(a.family, a.provider, approval.tx, { evmChainId: a.evmChainId });
    }
  } catch (e) {
    return { ok: false, error: walletErrorMessage(e, 'Approval failed.') };
  }

  // 2. Build.
  a.onPhase('building');
  let created: CreatedIntent;
  try {
    created = await api<CreatedIntent>(r.build, { method: 'POST', body: a.params });
  } catch (e) {
    return { ok: false, error: `Could not build the transaction. ${e instanceof Error ? e.message : ''}`.trim() };
  }

  // 3. Sign and broadcast on the source network.
  a.onPhase('signing');
  let txHash: string;
  try {
    txHash = await signAndBroadcast(a.family, a.provider, created.tx, { evmChainId: a.evmChainId });
  } catch (e) {
    return { ok: false, error: walletErrorMessage(e, 'The transaction was not sent.') };
  }

  const order: TrackedOrder = {
    id: txHash,
    kind: a.kind,
    srcChainKey: a.srcChainKey,
    walletAddress: a.srcAddress,
    pair: a.pair,
    amountIn: a.amountIn,
    minOut: a.minOut,
    createdAt: Date.now(),
    phase: 'submitting',
    intent: created.intent,
    relayData: created.relayData.payload,
  };
  // Persist before submitting: if the tab closes now, this record resumes the order.
  saveOrder(order);

  // 4. Hand off. Idempotent on (txHash, srcChainKey).
  a.onPhase('submitting', order);
  try {
    await apiRetry(`${r.prefix}/submit-tx`, {
      method: 'POST',
      body: {
        txHash,
        srcChainKey: a.srcChainKey,
        walletAddress: a.srcAddress, // the source signer
        intent: created.intent,
        relayData: created.relayData.payload, // the hex string, not the object
        ...operationOf(a.kind),
      },
    });
  } catch (e) {
    const msg = `Sent on-chain but not yet handed to SODAX (${e instanceof Error ? e.message : 'network'}). It retries when you reopen the terminal.`;
    saveOrder({ ...order, phase: 'submitting', message: msg });
    return { ok: false, error: msg };
  }

  const next = { ...order, phase: 'relaying' as Phase };
  saveOrder(next);
  a.onPhase('relaying', next);
  return { ok: true, order: next };
}

/** One status read. Limit orders sit `solved`-less while resting, so "posted" reads as open. */
export async function pollOrder(o: TrackedOrder): Promise<TrackedOrder> {
  const prefix = prefixOf(o.kind);
  const raw = await api<unknown>(`${prefix}/submit-tx/status`, { search: { txHash: o.id, srcChainKey: o.srcChainKey } });
  const row = unwrap<{
    status: string;
    userMessage?: string;
    intentCancelled?: boolean;
    result?: { fillTxHash?: string };
  }>(raw);
  let phase: Phase = o.phase;
  if (row.status === 'solved') phase = 'settled';
  else if (row.status === 'failed') phase = row.intentCancelled ? 'cancelled' : 'failed';
  else if (row.status === 'posted_execution') phase = o.kind === 'limit' ? 'open' : 'filling';
  else if (row.status === 'posting_execution') phase = 'filling';
  else if (row.status === 'relayed' || row.status === 'relaying' || row.status === 'pending') phase = 'relaying';
  return { ...o, phase, fillTxHash: row.result?.fillTxHash ?? o.fillTxHash, message: row.userMessage ?? o.message };
}

/** Re-sends a stored submit-tx (safe: idempotent) for orders that never reached the backend. */
export async function resubmit(o: TrackedOrder) {
  const prefix = prefixOf(o.kind);
  await apiRetry(`${prefix}/submit-tx`, {
    method: 'POST',
    body: {
      txHash: o.id,
      srcChainKey: o.srcChainKey,
      walletAddress: o.walletAddress,
      intent: o.intent,
      relayData: o.relayData,
      ...operationOf(o.kind),
    },
  });
}

/** Builds the cancel transaction for an open intent and has its creator sign it. */
export async function cancelIntent(args: {
  srcChainKey: string;
  intent: ApiIntent;
  family: ChainFamily;
  provider: unknown;
  evmChainId: number | null;
}): Promise<string> {
  const intent = {
    ...args.intent,
    srcChain: String(args.intent.srcChain),
    dstChain: String(args.intent.dstChain),
  };
  const { tx } = await api<{ tx: BuiltTx }>('swaps/intents/cancel', {
    method: 'POST',
    body: { srcChainKey: args.srcChainKey, intent },
  });
  return signAndBroadcast(args.family, args.provider, tx, { evmChainId: args.evmChainId });
}

export async function swapDeadline(offsetSeconds = 300): Promise<string> {
  return (await api<{ deadline: string }>('swaps/deadline', { search: { offsetSeconds } })).deadline;
}
