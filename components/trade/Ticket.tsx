'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ArrowDownUp } from 'lucide-react';
import { useXAccount } from '@sodax/wallet-sdk-react';
import type { ChainType } from '@sodax/types';
import { TokenOnChain } from '@/components/common/Icons';
import { RouteDiagram } from './RouteDiagram';
import { TokenPicker, tokenKey } from './TokenPicker';
import { ConnectButton } from '@/components/app/TopBar';
import { tokenPrice, useOracle, type RegistryIndex } from '@/lib/data';
import { useTokenBalances } from '@/lib/balances';
import { useFamilyWallet, familyLabel } from '@/lib/wallet';
import { SIGNABLE } from '@/lib/signer';
import {
  PHASE_LABEL,
  executeIntent,
  humanQuoteError,
  pollOrder,
  quoteSwap,
  swapDeadline,
  type Phase,
  type TrackedOrder,
  saveOrder,
} from '@/lib/intents';
import { useShowcase, simulatePhases } from '@/lib/showcase';
import { fmtNum, fmtPct, fmtUsd, formatUnits, parseUnits, unitsToNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { ChainFamily, RegistryToken } from '@/lib/types';

export type TicketMode = 'market' | 'limit';

const SLIPPAGE = [10, 50, 100];
const FLOW: Phase[] = ['checking', 'approving', 'building', 'signing', 'submitting', 'relaying', 'filling', 'settled'];

function useDebounced<T>(v: T, ms: number): T {
  const [d, setD] = useState(v);
  useEffect(() => {
    const t = setTimeout(() => setD(v), ms);
    return () => clearTimeout(t);
  }, [v, ms]);
  return d;
}

function TokenButton({ t, onClick, label }: { t: RegistryToken | null; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className="flex h-10 shrink-0 items-center gap-2 rounded-[2px] border border-z5 bg-z2 pr-2 pl-2 text-[13px] font-medium text-z10 hover:border-z7"
    >
      {t ? <TokenOnChain symbol={t.symbol} chainKey={t.chainKey} size={22} /> : <span className="size-[22px] rounded-full border border-dashed border-z6" />}
      <span className="max-w-[8ch] truncate">{t?.symbol ?? 'Select'}</span>
      <ChevronDown className="size-3.5 text-z8" aria-hidden="true" />
    </button>
  );
}

export function Ticket({
  registry,
  src,
  dst,
  setSrc,
  setDst,
  mode,
  setMode,
}: {
  registry: RegistryIndex;
  src: RegistryToken | null;
  dst: RegistryToken | null;
  setSrc: (t: RegistryToken) => void;
  setDst: (t: RegistryToken) => void;
  mode: TicketMode;
  setMode: (m: TicketMode) => void;
}) {
  const showcase = useShowcase();
  const { data: book } = useOracle();
  const [amount, setAmount] = useState('');
  const [slip, setSlip] = useState(50);
  const [limitPrice, setLimitPrice] = useState('');
  const [manualRecipient, setManualRecipient] = useState('');
  const [picker, setPicker] = useState<'src' | 'dst' | null>(null);
  const [phase, setPhase] = useState<Phase | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [order, setOrder] = useState<TrackedOrder | null>(null);

  const srcChain = src ? registry.chainByKey.get(src.chainKey) ?? null : null;
  const dstChain = dst ? registry.chainByKey.get(dst.chainKey) ?? null : null;
  const srcFamily = (srcChain?.type ?? null) as ChainFamily | null;
  const dstFamily = (dstChain?.type ?? null) as ChainFamily | null;
  const { address: srcAddress, provider } = useFamilyWallet(srcFamily);
  const dstAccount = useXAccount({ xChainType: (dstFamily ?? 'EVM') as ChainType });
  const recipient = (dstFamily ? dstAccount.address : undefined) ?? manualRecipient.trim();

  const balances = useTokenBalances(srcFamily, srcAddress, src ? [src] : []);
  const balance = src ? balances.data?.[tokenKey(src)] : undefined;

  const units = src ? parseUnits(amount, src.decimals) : null;
  const dUnits = useDebounced(units, 350);
  const quote = useQuery({
    queryKey: ['quote', src && tokenKey(src), dst && tokenKey(dst), dUnits?.toString()],
    enabled: Boolean(src && dst && dUnits && dUnits > 0n),
    refetchInterval: 20_000,
    retry: (n, e) => n < 1 && !/not supported|liquidity|minimum/i.test(String(e)),
    queryFn: ({ signal }) =>
      quoteSwap(
        {
          tokenSrc: src!.address,
          tokenSrcChainKey: src!.chainKey,
          tokenDst: dst!.address,
          tokenDstChainKey: dst!.chainKey,
          amount: dUnits!.toString(),
        },
        signal,
      ),
  });
  const stale = units !== dUnits;
  const quoted = !stale ? quote.data : undefined;

  const marketPrice = useMemo(() => {
    // Price of 1 dst in src terms, from the live quote.
    if (!quoted || !units || !src || !dst) return null;
    const out = unitsToNumber(quoted, dst.decimals);
    const inp = unitsToNumber(units, src.decimals);
    return out > 0 ? inp / out : null;
  }, [quoted, units, src, dst]);

  // A fresh pair resets the limit price to the market.
  const pairKey = `${src && tokenKey(src)}|${dst && tokenKey(dst)}`;
  const lastPair = useRef(pairKey);
  useEffect(() => {
    if (lastPair.current !== pairKey) {
      lastPair.current = pairKey;
      setLimitPrice('');
      setOrder(null);
      setPhase(null);
      setError(null);
    }
  }, [pairKey]);

  const minOut: bigint | null = useMemo(() => {
    if (!dst || !units || units <= 0n) return null;
    if (mode === 'market') return quoted ? (quoted * BigInt(10_000 - slip)) / 10_000n : null;
    const p = Number(limitPrice);
    if (!Number.isFinite(p) || p <= 0 || !src) return null;
    const out = unitsToNumber(units, src.decimals) / p;
    return parseUnits(out.toFixed(Math.min(dst.decimals, 8)), dst.decimals);
  }, [dst, src, units, mode, quoted, slip, limitPrice]);

  const srcPrice = tokenPrice(book, src);
  const dstPrice = tokenPrice(book, dst);
  const inUsd = srcPrice !== null && units ? unitsToNumber(units, src!.decimals) * srcPrice : null;
  const outUsd = dstPrice !== null && quoted ? unitsToNumber(quoted, dst!.decimals) * dstPrice : null;
  const impact = inUsd && outUsd ? outUsd / inUsd - 1 : null;
  const limitVsMarket = mode === 'limit' && marketPrice && Number(limitPrice) > 0 ? Number(limitPrice) / marketPrice - 1 : null;

  const busy = phase !== null && !['settled', 'failed', 'cancelled', 'open'].includes(phase) && !error;
  const insufficient = balance !== undefined && units !== null && units > balance;

  /* ------------------------------------------------------------- the button */
  let cta: { label: string; disabled: boolean; connect?: ChainFamily } = { label: '', disabled: true };
  if (!src || !dst) cta = { label: 'Choose both sides', disabled: true };
  else if (!units || units <= 0n) cta = { label: 'Enter an amount', disabled: true };
  else if (!showcase && srcFamily && !SIGNABLE.has(srcFamily)) cta = { label: `Trading from ${familyLabel(srcFamily)} is not wired yet`, disabled: true };
  else if (!showcase && !srcAddress) cta = { label: `Connect ${familyLabel(srcFamily!)} wallet`, disabled: false, connect: srcFamily! };
  else if (!showcase && insufficient) cta = { label: `Not enough ${src.symbol}`, disabled: true };
  else if (!showcase && !recipient) cta = { label: `Add a ${dstChain?.name ?? ''} recipient`, disabled: true };
  else if (mode === 'market' && quote.isError && !stale) cta = { label: 'No quote for this route', disabled: true };
  else if (mode === 'market' && !quoted) cta = { label: 'Quoting…', disabled: true };
  else if (mode === 'limit' && !minOut) cta = { label: 'Set a limit price', disabled: true };
  else if (busy) cta = { label: PHASE_LABEL[phase!], disabled: true };
  else cta = { label: mode === 'market' ? `Buy ${dst.symbol}` : `Place limit for ${dst.symbol}`, disabled: false };

  async function submit() {
    if (!src || !dst || !units || !minOut) return;
    setError(null);
    setOrder(null);
    const kind = mode === 'market' ? 'swap' : 'limit';
    if (showcase) {
      await simulatePhases(kind, p => setPhase(p));
      return;
    }
    if (!srcFamily || !srcAddress) return;
    try {
      const deadline = mode === 'market' ? await swapDeadline(300) : undefined;
      const params: Record<string, unknown> = {
        srcChainKey: src.chainKey,
        dstChainKey: dst.chainKey,
        inputToken: src.address,
        outputToken: dst.address,
        inputAmount: units.toString(),
        minOutputAmount: minOut.toString(),
        allowPartialFill: false,
        srcAddress,
        dstAddress: recipient,
        ...(deadline ? { deadline } : {}),
      };
      const res = await executeIntent({
        kind,
        family: srcFamily,
        provider,
        evmChainId: srcChain?.evmChainId ?? null,
        srcChainKey: src.chainKey,
        srcAddress,
        pair: `${src.symbol} → ${dst.symbol}`,
        amountIn: `${fmtNum(unitsToNumber(units, src.decimals))} ${src.symbol}`,
        minOut: `${fmtNum(unitsToNumber(minOut, dst.decimals))} ${dst.symbol}`,
        params,
        onPhase: (p, extra) => {
          setPhase(p);
          if (extra?.id) setOrder(o => ({ ...(o ?? (extra as TrackedOrder)), ...extra }));
        },
      });
      if (!res.ok) {
        setError(res.error);
        setPhase('failed');
        return;
      }
      setOrder(res.order);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
      setPhase('failed');
    }
  }

  // Follow the order to a terminal state.
  useEffect(() => {
    if (!order || ['settled', 'failed', 'cancelled'].includes(order.phase)) return;
    if (order.kind === 'limit' && order.phase === 'open') return;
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
  }, [order]);

  const flip = () => {
    if (!src || !dst) return;
    setSrc(dst);
    setDst(src);
    setAmount('');
  };

  const pct = (p: number) => {
    if (!src || balance === undefined) return;
    setAmount(formatUnits((balance * BigInt(p)) / 100n, src.decimals));
  };

  return (
    <div className="flex flex-col">
      {/* mode */}
      <div className="grid grid-cols-2 border-b border-hair" role="tablist" aria-label="Order type">
        {(['market', 'limit'] as const).map(m => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            onClick={() => setMode(m)}
            className={cn('relative h-10 text-[12px] font-medium', mode === m ? 'text-z10' : 'text-z8 hover:text-z10')}
          >
            {m === 'market' ? 'Market' : 'Limit'}
            {mode === m && <span className="absolute inset-x-0 -bottom-px h-px bg-z10" aria-hidden="true" />}
          </button>
        ))}
      </div>

      {/* pay */}
      <div className="px-4 pt-4 pb-3">
        <div className="mb-2 flex items-center justify-between">
          <label htmlFor="pay" className="label">
            Pay
          </label>
          {srcAddress && src && (
            <span className="flex items-center gap-2 text-[11px] text-z8">
              <span className="num">
                {balance === undefined ? (balances.isLoading ? '…' : '—') : `${fmtNum(unitsToNumber(balance, src.decimals))} ${src.symbol}`}
              </span>
              {balance !== undefined && balance > 0n && (
                <>
                  <button type="button" onClick={() => pct(50)} className="text-z9 hover:text-z10">
                    Half
                  </button>
                  <button type="button" onClick={() => pct(100)} className="text-z9 hover:text-z10">
                    Max
                  </button>
                </>
              )}
            </span>
          )}
        </div>
        <div className="flex items-center gap-3">
          <input
            id="pay"
            inputMode="decimal"
            autoComplete="off"
            placeholder="0"
            value={amount}
            onChange={e => {
              const v = e.target.value.replace(',', '.');
              if (/^\d*\.?\d*$/.test(v)) setAmount(v);
            }}
            className={cn('num h-10 min-w-0 flex-1 bg-transparent text-[28px] font-medium tracking-[-0.02em] text-z10 outline-none placeholder:text-z6', insufficient && 'text-down')}
          />
          <TokenButton t={src} onClick={() => setPicker('src')} label="Choose the token you pay with" />
        </div>
        <p className="num mt-1 h-4 text-[11px] text-z8">{inUsd !== null ? fmtUsd(inUsd) : ''}</p>
      </div>

      <div className="relative h-px bg-hair">
        <button
          type="button"
          onClick={flip}
          aria-label="Swap sides"
          className="absolute top-1/2 left-4 grid size-7 -translate-y-1/2 place-items-center rounded-[2px] border border-z5 bg-z1 text-z8 hover:text-z10"
        >
          <ArrowDownUp className="size-3.5" />
        </button>
      </div>

      {/* receive */}
      <div className="px-4 pt-4 pb-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="label">{mode === 'market' ? 'Receive' : 'Receive at least'}</span>
          {dst && <span className="text-[11px] text-z8">on {dstChain?.name}</span>}
        </div>
        <div className="flex items-center gap-3">
          <output
            aria-live="polite"
            className={cn(
              'num block h-10 min-w-0 flex-1 truncate text-[28px] leading-10 font-medium tracking-[-0.02em]',
              quote.isFetching && !quoted ? 'text-z6' : 'text-z10',
            )}
          >
            {mode === 'market'
              ? quoted && dst
                ? fmtNum(unitsToNumber(quoted, dst.decimals), 6)
                : quote.isFetching || stale
                  ? units && units > 0n
                    ? '…'
                    : '0'
                  : '0'
              : minOut && dst
                ? fmtNum(unitsToNumber(minOut, dst.decimals), 6)
                : '0'}
          </output>
          <TokenButton t={dst} onClick={() => setPicker('dst')} label="Choose the token you receive" />
        </div>
        <p className="num mt-1 h-4 text-[11px] text-z8">
          {mode === 'market' && outUsd !== null ? (
            <>
              {fmtUsd(outUsd)}
              {impact !== null && Math.abs(impact) > 0.0005 && (
                <span className={cn('ml-2', impact < -0.02 ? 'text-down' : 'text-z8')}>{fmtPct(impact, 2, { sign: true })}</span>
              )}
            </>
          ) : null}
        </p>
      </div>

      {mode === 'limit' && (
        <div className="border-t border-hair px-4 py-3">
          <div className="mb-2 flex items-center justify-between">
            <label htmlFor="limit" className="label">
              Limit price, {src?.symbol ?? 'pay'} per {dst?.symbol ?? 'token'}
            </label>
            {marketPrice && (
              <button type="button" onClick={() => setLimitPrice(marketPrice.toPrecision(6))} className="num text-[11px] text-z9 hover:text-z10">
                Market {fmtNum(marketPrice, 6)}
              </button>
            )}
          </div>
          <input
            id="limit"
            inputMode="decimal"
            placeholder={marketPrice ? marketPrice.toPrecision(6) : '0'}
            value={limitPrice}
            onChange={e => {
              const v = e.target.value.replace(',', '.');
              if (/^\d*\.?\d*$/.test(v)) setLimitPrice(v);
            }}
            className="num h-9 w-full rounded-[2px] border border-z5 bg-z0 px-3 text-[15px] text-z10 outline-none focus:border-z8"
          />
          <p className="mt-1.5 text-[11px] text-z8">
            {limitVsMarket !== null ? (
              <span className={cn('num', limitVsMarket < 0 ? 'text-up' : 'text-caution')}>
                {fmtPct(Math.abs(limitVsMarket))} {limitVsMarket < 0 ? 'below' : 'above'} market
              </span>
            ) : (
              'Rests on the SODAX book until a solver fills it or you cancel. No expiry.'
            )}
          </p>
        </div>
      )}

      {/* recipient, only when the destination family is not connected */}
      {dst && dstFamily && !dstAccount.address && !showcase && (
        <div className="border-t border-hair px-4 py-3">
          <label htmlFor="rcpt" className="label mb-2 block">
            Recipient on {dstChain?.name}
          </label>
          <div className="flex gap-2">
            <input
              id="rcpt"
              placeholder={`${familyLabel(dstFamily)} address`}
              value={manualRecipient}
              onChange={e => setManualRecipient(e.target.value)}
              spellCheck={false}
              className="num h-9 min-w-0 flex-1 rounded-[2px] border border-z5 bg-z0 px-3 text-[12px] text-z10 outline-none focus:border-z8"
            />
            <ConnectButton family={dstFamily} label="Connect" className="h-9" />
          </div>
        </div>
      )}

      <RouteDiagram
        from={srcChain ? { key: srcChain.key, name: srcChain.name } : null}
        to={dstChain ? { key: dstChain.key, name: dstChain.name } : null}
        lit={mode === 'market' ? Boolean(quoted) : Boolean(minOut)}
        busy={quote.isFetching}
        note={
          mode === 'market' && quote.isError && !stale ? (
            <span className="text-down">{humanQuoteError(quote.error)}</span>
          ) : undefined
        }
      />

      {/* terms */}
      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 px-4 py-3 text-[11px]">
        {mode === 'market' && (
          <>
            <dt className="text-z8">Slippage</dt>
            <dd className="flex gap-px bg-z3 p-px">
              {SLIPPAGE.map(s => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={slip === s}
                  onClick={() => setSlip(s)}
                  className={cn('num h-5 px-1.5 text-[11px]', slip === s ? 'bg-z5 text-z10' : 'bg-z1 text-z8 hover:text-z10')}
                >
                  {(s / 100).toFixed(1)}%
                </button>
              ))}
            </dd>
            <dt className="text-z8">Minimum received</dt>
            <dd className="num text-right text-z9">{minOut && dst ? `${fmtNum(unitsToNumber(minOut, dst.decimals), 6)} ${dst.symbol}` : '—'}</dd>
            <dt className="text-z8">Rate</dt>
            <dd className="num text-right text-z9">{marketPrice && src && dst ? `1 ${dst.symbol} = ${fmtNum(marketPrice, 6)} ${src.symbol}` : '—'}</dd>
          </>
        )}
        <dt className="text-z8">Partner fee</dt>
        <dd className="num text-right text-z9">0.15%</dd>
      </dl>

      {/* action */}
      <div className="px-4 pb-4">
        {cta.connect ? (
          <ConnectButton family={cta.connect} label={cta.label} className="h-11 w-full justify-center text-[13px]" />
        ) : (
          <button
            type="button"
            disabled={cta.disabled}
            onClick={submit}
            className={cn(
              'h-11 w-full rounded-[2px] text-[13px] font-semibold transition-colors',
              cta.disabled ? 'cursor-not-allowed bg-z3 text-z7' : 'bg-cherry text-white hover:bg-[oklch(0.6_0.2_355)] active:translate-y-px',
            )}
          >
            {cta.label}
          </button>
        )}

        {phase && (
          <ol className="mt-3 space-y-1" aria-live="polite" aria-label="Order progress">
            {FLOW.filter(p => !(mode === 'limit' && (p === 'filling' || p === 'settled')))
              .concat(mode === 'limit' ? ['open'] : [])
              .map(p => {
                const idx = FLOW.indexOf(p);
                const cur = phase === 'open' ? FLOW.length : FLOW.indexOf(phase);
                const done = phase === 'settled' || (cur > idx && idx !== -1) || (p === 'open' && phase === 'open');
                const active = p === phase;
                return (
                  <li key={p} className="flex items-center gap-2 text-[11px]">
                    <span
                      className={cn(
                        'size-1.5 shrink-0',
                        done ? 'bg-up' : active ? (phase === 'failed' ? 'bg-down' : 'animate-pulse bg-cherry') : 'bg-z5',
                      )}
                      aria-hidden="true"
                    />
                    <span className={cn(done ? 'text-z9' : active ? 'text-z10' : 'text-z7')}>{PHASE_LABEL[p]}</span>
                  </li>
                );
              })}
          </ol>
        )}
        {error && (
          <p role="alert" className="mt-3 border-l-2 border-down bg-z2 px-3 py-2 text-[12px] text-z9">
            {error}
          </p>
        )}
        {phase === 'settled' && (
          <p className="mt-3 border-l-2 border-up bg-z2 px-3 py-2 text-[12px] text-z9">
            Filled. {order?.fillTxHash ? <span className="num">Fill tx {order.fillTxHash.slice(0, 10)}…</span> : 'Funds are on their way to the destination wallet.'}
          </p>
        )}
        {phase === 'open' && (
          <p className="mt-3 border-l-2 border-cherry bg-z2 px-3 py-2 text-[12px] text-z9">
            Your limit order is on the book. Manage or cancel it in Portfolio.
          </p>
        )}
        {showcase && <p className="mt-3 text-[11px] text-caution">Showcase mode: the sequence above is simulated. Nothing is signed or sent.</p>}
      </div>

      {picker && (
        <TokenPicker
          open
          onOpenChange={o => !o && setPicker(null)}
          registry={registry}
          title={picker === 'src' ? 'Pay with' : 'Receive'}
          initialChain={picker === 'src' ? src?.chainKey : null}
          stocksOnly={picker === 'dst' && Boolean(dst?.isRwa)}
          exclude={picker === 'src' ? (dst ? tokenKey(dst) : undefined) : src ? tokenKey(src) : undefined}
          onPick={t => (picker === 'src' ? setSrc(t) : setDst(t))}
        />
      )}
    </div>
  );
}
