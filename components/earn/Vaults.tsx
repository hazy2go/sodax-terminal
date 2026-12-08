'use client';

import { useEffect, useMemo, useState } from 'react';
import { useConnectedChains, useXAccount } from '@sodax/wallet-sdk-react';
import type { ChainType } from '@sodax/types';
import { useQuery } from '@tanstack/react-query';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { TokenIcon, TokenOnChain } from '@/components/common/Icons';
import { ErrorLine, Section, Skel } from '@/components/common/States';
import { ConnectButton } from '@/components/app/TopBar';
import { TokenPicker, tokenKey } from '@/components/trade/TokenPicker';
import { api } from '@/lib/api';
import { rayToFraction, tokenPrice, useOracle, useVaultApr, useVaultTvl, useVaults, wadToNumber, type RegistryIndex } from '@/lib/data';
import { executeIntent, quoteVault, quoteVaultWithdraw, humanQuoteError, swapDeadline, pollOrder, saveOrder, type Phase, type TrackedOrder, PHASE_LABEL } from '@/lib/intents';
import { hubWalletFor } from '@/lib/sdk';
import { useFamilyWallet, familyLabel } from '@/lib/wallet';
import { SIGNABLE } from '@/lib/signer';
import { useShowcase, simulatePhases } from '@/lib/showcase';
import { fmtNum, fmtPct, fmtUsd, formatUnits, parseUnits, unitsToNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { ChainFamily, LeverageVault, RegistryToken } from '@/lib/types';

function useVaultPosition(vault: string) {
  return useQuery({
    queryKey: ['lev-pos', vault],
    refetchInterval: 120_000,
    queryFn: () => api<{ collateral: string; debt: string; ltv: string; healthFactor: string }>('leverage-yield/position', { search: { vault } }),
  });
}

function vaultLabel(v: LeverageVault) {
  return v.name.replace(/^lsoda/i, '');
}

function VaultRow({ v, onOpen }: { v: LeverageVault; onOpen: (m: 'deposit' | 'withdraw') => void }) {
  const apr = useVaultApr(v.vault);
  const tvl = useVaultTvl(v.vault);
  const pos = useVaultPosition(v.vault);
  const { data: book } = useOracle();
  const price = book?.byAddress.get(v.asset.toLowerCase()) ?? null;
  const tvlUsd = tvl.data && price !== null ? wadToNumber(tvl.data) * price : null;
  const net = apr.data ? rayToFraction(apr.data.effectiveNetAprRay) : null;
  const lev = apr.data ? wadToNumber(apr.data.leverageMultiplierWad) : null;
  const hf = pos.data ? wadToNumber(pos.data.healthFactor) : null;

  return (
    <tr className="border-b border-z2">
      <td className="px-4 py-3">
        <span className="flex items-center gap-2.5">
          <TokenIcon symbol={vaultLabel(v)} size={22} />
          <span>
            <span className="block font-semibold text-z10">{vaultLabel(v)}</span>
            <span className="block text-[11px] text-z8">{v.lsdSource?.label ?? 'Leveraged staking'}</span>
          </span>
        </span>
      </td>
      <td className={cn('num px-3 py-3 text-right text-[15px] font-semibold', net !== null && net < 0 ? 'text-down' : 'text-up')}>{apr.isLoading ? <Skel className="ml-auto h-4 w-14" /> : fmtPct(net)}</td>
      <td className="num px-3 py-3 text-right text-z9">{lev ? `${lev.toFixed(1)}×` : '—'}</td>
      <td className="num px-3 py-3 text-right text-z9">{fmtUsd(tvlUsd, { compact: true })}</td>
      <td className={cn('num px-3 py-3 text-right', hf !== null && hf < 1.1 ? 'text-caution' : 'text-z9')}>{hf ? hf.toFixed(2) : '—'}</td>
      <td className="px-4 py-3 text-right">
        <span className="inline-flex gap-1">
          <button type="button" onClick={() => onOpen('deposit')} className="h-7 rounded-[2px] border border-z5 px-3 text-[12px] text-z10 hover:border-cherry hover:text-cherry-ink">
            Deposit
          </button>
          <button type="button" onClick={() => onOpen('withdraw')} className="h-7 rounded-[2px] border border-z4 px-3 text-[12px] text-z8 hover:border-z7 hover:text-z10">
            Withdraw
          </button>
        </span>
      </td>
    </tr>
  );
}

/** Follows a submitted vault order to a terminal state, the same way the ticket does. */
function useFollow(setPhase: (p: Phase) => void) {
  const [order, setOrder] = useState<TrackedOrder | null>(null);
  useEffect(() => {
    if (!order || ['settled', 'failed', 'cancelled'].includes(order.phase)) return;
    const t = setTimeout(async () => {
      try {
        const next = await pollOrder(order);
        saveOrder(next);
        setOrder(next);
        setPhase(next.phase);
      } catch {
        setOrder({ ...order });
      }
    }, 3000);
    return () => clearTimeout(t);
  }, [order, setPhase]);
  return setOrder;
}

const SLIP_BPS = 50n;

function DepositPane({ v, registry, busy, phase, setPhase }: PaneProps) {
  const showcase = useShowcase();
  const { data: book } = useOracle();
  const defaultToken = useMemo(
    () => registry.tokens.find(t => t.chainKey === 'sonic' && t.symbol === 'USDC') ?? registry.tokens[0] ?? null,
    [registry.tokens],
  );
  const [token, setToken] = useState<RegistryToken | null>(defaultToken);
  const [picking, setPicking] = useState(false);
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string | null>(null);
  const follow = useFollow(setPhase);
  const chain = token ? registry.chainByKey.get(token.chainKey) : undefined;
  const family = (chain?.type ?? null) as ChainFamily | null;
  const { address, provider } = useFamilyWallet(family);
  const units = token ? parseUnits(amount, token.decimals) : null;

  const quote = useQuery({
    queryKey: ['lev-quote', v.vault, token && tokenKey(token), units?.toString()],
    enabled: Boolean(token && units && units > 0n),
    retry: false,
    queryFn: ({ signal }) => quoteVault({ vault: v.vault, tokenSrc: token!.address, tokenSrcChainKey: token!.chainKey, amount: units!.toString() }, signal),
  });
  const shares = quote.data;
  const minShares = shares ? (shares * (10_000n - SLIP_BPS)) / 10_000n : null;
  const inUsd = units && token ? (tokenPrice(book, token) ?? 0) * unitsToNumber(units, token.decimals) : null;

  async function go() {
    if (!token || !units || !minShares) return;
    setError(null);
    if (showcase) {
      await simulatePhases('vault', setPhase);
      return;
    }
    if (!family || !address) return;
    const deadline = await swapDeadline(600);
    const res = await executeIntent({
      kind: 'vault',
      family,
      provider,
      evmChainId: chain?.evmChainId ?? null,
      srcChainKey: token.chainKey,
      srcAddress: address,
      pair: `${token.symbol} → ${v.name}`,
      amountIn: `${amount} ${token.symbol}`,
      minOut: `${fmtNum(unitsToNumber(minShares, 18))} ${v.name}`,
      params: {
        vault: v.vault,
        srcChainKey: token.chainKey,
        srcAddress: address,
        inputToken: token.address,
        inputAmount: units.toString(),
        minOutputAmount: minShares.toString(),
        deadline,
      },
      onPhase: p => setPhase(p),
    });
    if (!res.ok) {
      setError(res.error);
      setPhase('failed');
    } else follow(res.order);
  }

  return (
    <div className="space-y-4 px-5 py-4">
      <div>
        <label htmlFor="v-amt" className="label mb-2 block">
          Pay
        </label>
        <div className="flex gap-2">
          <input
            id="v-amt"
            inputMode="decimal"
            placeholder="0"
            value={amount}
            onChange={e => /^\d*\.?\d*$/.test(e.target.value) && setAmount(e.target.value)}
            className="num h-10 min-w-0 flex-1 rounded-[2px] border border-z5 bg-z0 px-3 text-[18px] text-z10 outline-none focus:border-z8"
          />
          <button type="button" onClick={() => setPicking(true)} className="flex h-10 items-center gap-2 rounded-[2px] border border-z5 bg-z2 px-2 text-[13px] text-z10">
            {token && <TokenOnChain symbol={token.symbol} chainKey={token.chainKey} size={20} />}
            {token?.symbol ?? 'Select'}
          </button>
        </div>
        <p className="num mt-1 h-4 text-[11px] text-z8">{inUsd ? fmtUsd(inUsd) : ''}</p>
      </div>
      <dl className="grid grid-cols-[1fr_auto] gap-y-1.5 text-[12px]">
        <dt className="text-z8">You receive</dt>
        <dd className="num text-right text-z10">{quote.isFetching ? '…' : shares ? `${fmtNum(unitsToNumber(shares, 18), 6)} ${v.name}` : '—'}</dd>
        <dt className="text-z8">Minimum, 0.5% slippage</dt>
        <dd className="num text-right text-z9">{minShares ? fmtNum(unitsToNumber(minShares, 18), 6) : '—'}</dd>
      </dl>
      {quote.isError && <p className="text-[12px] text-down">{humanQuoteError(quote.error)}</p>}
      {!showcase && family && !SIGNABLE.has(family) ? (
        <p className="text-[12px] text-caution">Paying from {familyLabel(family)} is not wired yet.</p>
      ) : !showcase && family && !address ? (
        <ConnectButton family={family} label={`Connect ${familyLabel(family)} wallet`} className="h-11 w-full justify-center" />
      ) : (
        <button
          type="button"
          disabled={!minShares || busy}
          onClick={go}
          className="h-11 w-full rounded-[2px] bg-cherry text-[13px] font-semibold text-white hover:bg-[oklch(0.6_0.2_355)] disabled:cursor-not-allowed disabled:bg-z3 disabled:text-z7"
        >
          {busy && phase ? PHASE_LABEL[phase] : 'Deposit'}
        </button>
      )}
      {phase === 'settled' && <p className="border-l-2 border-up bg-z2 px-3 py-2 text-[12px] text-z9">Deposited. Vault shares are in your hub wallet for {chain?.name}.</p>}
      {error && <p role="alert" className="border-l-2 border-down bg-z2 px-3 py-2 text-[12px] text-z9">{error}</p>}
      {picking && <TokenPicker open onOpenChange={o => !o && setPicking(false)} registry={registry} title="Pay with" initialChain={token?.chainKey} onPick={setToken} />}
    </div>
  );
}

/**
 * Exit: vault shares (held by the hub wallet of the network you deposited
 * from) swapped back into any token on any network, in one intent.
 */
function WithdrawPane({ v, registry, busy, phase, setPhase }: PaneProps) {
  const showcase = useShowcase();
  const { data: book } = useOracle();
  const { chains: connected } = useConnectedChains();
  const families = connected.map(c => c.chainType as ChainFamily);
  const accounts = useMemo(
    () => registry.chains.filter(c => families.includes(c.type) && c.tokenCount > 0 && SIGNABLE.has(c.type)),
    [registry.chains, families],
  );
  const [accountKey, setAccountKey] = useState<string | null>(null);
  const account =
    accounts.find(c => c.key === accountKey) ??
    accounts.find(c => c.key === 'sonic') ??
    accounts[0] ??
    (showcase ? registry.chainByKey.get('sonic') ?? null : null);
  const { address, provider } = useFamilyWallet(account?.type);

  const [dst, setDst] = useState<RegistryToken | null>(null);
  const out =
    dst ??
    (account ? registry.tokens.find(t => t.chainKey === account.key && t.symbol === 'USDC') : undefined) ??
    registry.tokens.find(t => t.chainKey === 'sonic' && t.symbol === 'USDC') ??
    null;
  const outChain = out ? registry.chainByKey.get(out.chainKey) : undefined;
  const outAccount = useXAccount({ xChainType: (outChain?.type ?? 'EVM') as ChainType });
  const recipient = outChain?.type === account?.type ? address : outAccount.address;

  const [picking, setPicking] = useState(false);
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string | null>(null);
  const follow = useFollow(setPhase);

  const hub = useQuery({
    queryKey: ['hub-wallet', account?.key, address],
    enabled: Boolean(account && address && !showcase),
    staleTime: Infinity,
    retry: 1,
    queryFn: () => hubWalletFor(address!, account!.key),
  });
  const shareBal = useQuery({
    queryKey: ['lev-shares', v.vault, hub.data],
    enabled: Boolean(hub.data),
    refetchInterval: 30_000,
    queryFn: async () => BigInt((await api<{ balance: string }>('leverage-yield/share-balance', { search: { vault: v.vault, owner: hub.data! } })).balance),
  });
  const maxW = useQuery({
    queryKey: ['lev-maxw', v.vault, hub.data],
    enabled: Boolean(hub.data),
    refetchInterval: 30_000,
    queryFn: async () => BigInt((await api<{ maxWithdraw: string }>('leverage-yield/max-withdraw', { search: { vault: v.vault, owner: hub.data! } })).maxWithdraw),
  });

  const units = parseUnits(amount, 18);
  const over = shareBal.data !== undefined && units !== null && units > shareBal.data;
  const quote = useQuery({
    queryKey: ['lev-wquote', v.vault, account?.key, out && tokenKey(out), units?.toString()],
    enabled: Boolean(account && out && units && units > 0n),
    retry: false,
    queryFn: ({ signal }) =>
      quoteVaultWithdraw({ vault: v.vault, srcChainKey: account!.key, tokenDst: out!.address, tokenDstChainKey: out!.chainKey, amount: units!.toString() }, signal),
  });
  const minOut = quote.data ? (quote.data * (10_000n - SLIP_BPS)) / 10_000n : null;
  const assetPrice = book?.byAddress.get(v.asset.toLowerCase()) ?? null;
  const maxAssets = maxW.data !== undefined ? unitsToNumber(maxW.data, 18) : null;
  const outUsd = quote.data && out ? (tokenPrice(book, out) ?? 0) * unitsToNumber(quote.data, out.decimals) : null;

  async function go() {
    if (!account || !out || !units || !minOut) return;
    setError(null);
    if (showcase) {
      await simulatePhases('vaultWithdraw', setPhase);
      return;
    }
    if (!address || !recipient) return;
    const deadline = await swapDeadline(600);
    const res = await executeIntent({
      kind: 'vaultWithdraw',
      family: account.type,
      provider,
      evmChainId: account.evmChainId,
      srcChainKey: account.key,
      srcAddress: address,
      pair: `${v.name} → ${out.symbol}`,
      amountIn: `${amount} ${v.name}`,
      minOut: `${fmtNum(unitsToNumber(minOut, out.decimals))} ${out.symbol}`,
      params: {
        vault: v.vault,
        srcChainKey: account.key,
        srcAddress: address,
        dstChainKey: out.chainKey,
        outputToken: out.address,
        inputAmount: units.toString(),
        minOutputAmount: minOut.toString(),
        recipient,
        deadline,
      },
      onPhase: p => setPhase(p),
    });
    if (!res.ok) {
      setError(res.error);
      setPhase('failed');
    } else follow(res.order);
  }

  if (!showcase && accounts.length === 0) {
    return (
      <div className="px-5 py-6">
        <p className="text-[13px] font-medium text-z10">Connect the wallet you deposited from</p>
        <p className="mt-1 text-[12px] text-z8">Vault shares sit in the hub wallet of the network you paid from. Connect that wallet to see and withdraw them.</p>
        <ConnectButton label="Connect" className="mt-4 h-10" />
      </div>
    );
  }

  return (
    <div className="space-y-4 px-5 py-4">
      {accounts.length > 1 && (
        <div>
          <p className="label mb-2">Shares held via</p>
          <div className="flex flex-wrap gap-1">
            {accounts.map(c => (
              <button
                key={c.key}
                type="button"
                aria-pressed={account?.key === c.key}
                onClick={() => setAccountKey(c.key)}
                className={cn('h-7 rounded-[2px] border px-2 text-[11px]', account?.key === c.key ? 'border-z7 bg-z3 text-z10' : 'border-z4 text-z8 hover:text-z10')}
              >
                {c.name}
              </button>
            ))}
          </div>
        </div>
      )}

      <dl className="grid grid-cols-2 gap-4 border-y border-hair py-3">
        <div>
          <dt className="label">Your shares</dt>
          <dd className="num mt-1 text-[15px] text-z10">
            {showcase ? '—' : shareBal.isLoading || hub.isLoading ? '…' : shareBal.data !== undefined ? fmtNum(unitsToNumber(shareBal.data, 18), 6) : '—'}
          </dd>
        </div>
        <div>
          <dt className="label">Max withdraw</dt>
          <dd className="num mt-1 text-[15px] text-z10">
            {maxAssets !== null ? `${fmtNum(maxAssets, 6)} ${vaultLabel(v)}` : showcase ? '—' : '…'}
            {maxAssets !== null && assetPrice !== null && <span className="ml-1 text-[11px] text-z8">{fmtUsd(maxAssets * assetPrice)}</span>}
          </dd>
        </div>
      </dl>
      {hub.isError && <p className="text-[12px] text-down">Could not derive your hub wallet for {account?.name}.</p>}

      <div>
        <div className="mb-2 flex justify-between">
          <label htmlFor="w-amt" className="label">
            Shares to withdraw
          </label>
          {shareBal.data !== undefined && shareBal.data > 0n && (
            <button type="button" onClick={() => setAmount(formatUnits(shareBal.data!, 18))} className="text-[11px] text-z9 hover:text-z10">
              Max
            </button>
          )}
        </div>
        <input
          id="w-amt"
          inputMode="decimal"
          placeholder="0"
          value={amount}
          onChange={e => /^\d*\.?\d*$/.test(e.target.value) && setAmount(e.target.value)}
          className={cn('num h-10 w-full rounded-[2px] border border-z5 bg-z0 px-3 text-[18px] outline-none focus:border-z8', over ? 'text-down' : 'text-z10')}
        />
      </div>

      <div>
        <p className="label mb-2">Receive</p>
        <button type="button" onClick={() => setPicking(true)} className="flex h-10 w-full items-center gap-2 rounded-[2px] border border-z5 bg-z2 px-2 text-[13px] text-z10">
          {out && <TokenOnChain symbol={out.symbol} chainKey={out.chainKey} size={20} />}
          <span className="flex-1 text-left">{out ? `${out.symbol} on ${outChain?.name}` : 'Select'}</span>
          <span className="num text-z9">{quote.isFetching ? '…' : quote.data && out ? fmtNum(unitsToNumber(quote.data, out.decimals), 6) : ''}</span>
        </button>
        <p className="num mt-1 h-4 text-[11px] text-z8">
          {outUsd ? fmtUsd(outUsd) : ''}
          {minOut && out ? `  ·  min ${fmtNum(unitsToNumber(minOut, out.decimals), 6)} at 0.5% slippage` : ''}
        </p>
      </div>
      {quote.isError && <p className="text-[12px] text-down">{humanQuoteError(quote.error)}</p>}

      {!showcase && outChain && !recipient ? (
        <ConnectButton family={outChain.type} label={`Connect ${familyLabel(outChain.type)} to receive`} className="h-11 w-full justify-center" />
      ) : (
        <button
          type="button"
          disabled={!minOut || busy || over}
          onClick={go}
          className="h-11 w-full rounded-[2px] bg-cherry text-[13px] font-semibold text-white hover:bg-[oklch(0.6_0.2_355)] disabled:cursor-not-allowed disabled:bg-z3 disabled:text-z7"
        >
          {busy && phase ? PHASE_LABEL[phase] : over ? 'More than your shares' : 'Withdraw'}
        </button>
      )}
      {phase === 'settled' && <p className="border-l-2 border-up bg-z2 px-3 py-2 text-[12px] text-z9">Withdrawn. {out?.symbol} is on its way to {outChain?.name}.</p>}
      {error && <p role="alert" className="border-l-2 border-down bg-z2 px-3 py-2 text-[12px] text-z9">{error}</p>}
      {showcase && <p className="text-[11px] text-caution">Showcase mode: simulated, nothing is signed.</p>}
      {picking && <TokenPicker open onOpenChange={o => !o && setPicking(false)} registry={registry} title="Receive" initialChain={out?.chainKey} onPick={setDst} />}
    </div>
  );
}

type PaneProps = { v: LeverageVault; registry: RegistryIndex; busy: boolean; phase: Phase | null; setPhase: (p: Phase) => void };

function VaultDialog({ v, registry, initial, onClose }: { v: LeverageVault; registry: RegistryIndex; initial: 'deposit' | 'withdraw'; onClose: () => void }) {
  const [mode, setMode] = useState(initial);
  const [phase, setPhase] = useState<Phase | null>(null);
  const busy = phase !== null && !['settled', 'failed', 'cancelled'].includes(phase);
  const Pane = mode === 'deposit' ? DepositPane : WithdrawPane;
  return (
    <Dialog open onOpenChange={o => !o && !busy && onClose()}>
      <DialogContent className="w-[min(460px,calc(100vw-1.5rem))] max-w-none gap-0 rounded-[3px] border border-z5 bg-z1 p-0 sm:max-w-none">
        <div className="border-b border-hair px-5 py-4">
          <DialogTitle className="text-[15px] font-semibold text-z10">{vaultLabel(v)} vault</DialogTitle>
          <DialogDescription className="mt-1 text-[12px] text-z8">
            {mode === 'deposit'
              ? 'Pay with any token on any network. It is swapped into the vault in one intent, filled by solvers.'
              : 'Swap your vault shares back into any token on any network, in one intent.'}
          </DialogDescription>
        </div>
        <div className="grid grid-cols-2 border-b border-hair" role="tablist">
          {(['deposit', 'withdraw'] as const).map(m => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              disabled={busy}
              onClick={() => {
                setMode(m);
                setPhase(null);
              }}
              className={cn('relative h-10 text-[12px] font-medium', mode === m ? 'text-z10' : 'text-z8 hover:text-z10')}
            >
              {m === 'deposit' ? 'Deposit' : 'Withdraw'}
              {mode === m && <span className="absolute inset-x-0 -bottom-px h-px bg-z10" />}
            </button>
          ))}
        </div>
        <Pane key={mode} v={v} registry={registry} busy={busy} phase={phase} setPhase={setPhase} />
      </DialogContent>
    </Dialog>
  );
}

export function Vaults({ registry }: { registry: RegistryIndex }) {
  const { data, isLoading, isError, refetch } = useVaults();
  const [open, setOpen] = useState<{ v: LeverageVault; mode: 'deposit' | 'withdraw' } | null>(null);
  return (
    <Section title="Leverage Yield vaults" aside={<span>Looped liquid staking, one deposit</span>}>
      {isError ? (
        <ErrorLine className="m-4" onRetry={() => refetch()}>
          Vaults did not load from the SODAX API.
        </ErrorLine>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[620px] border-collapse text-[12px]">
            <thead>
              <tr className="border-b border-hair text-left">
                <th className="label px-4 py-2 font-medium">Vault</th>
                <th className="label px-3 py-2 text-right font-medium">Net APR</th>
                <th className="label px-3 py-2 text-right font-medium">Leverage</th>
                <th className="label px-3 py-2 text-right font-medium">TVL</th>
                <th className="label px-3 py-2 text-right font-medium">Health</th>
                <th className="w-44" />
              </tr>
            </thead>
            <tbody>
              {isLoading &&
                Array.from({ length: 3 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={6} className="px-4 py-3">
                      <Skel className="h-5 w-full" />
                    </td>
                  </tr>
                ))}
              {data?.map(v => <VaultRow key={v.vault} v={v} onOpen={mode => setOpen({ v, mode })} />)}
            </tbody>
          </table>
        </div>
      )}
      {open && <VaultDialog v={open.v} initial={open.mode} registry={registry} onClose={() => setOpen(null)} />}
    </Section>
  );
}
