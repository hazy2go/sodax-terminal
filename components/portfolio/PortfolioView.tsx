'use client';

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useConnectedChains } from '@sodax/wallet-sdk-react';
import { ChainIcon, TokenOnChain } from '@/components/common/Icons';
import { EmptyState, ErrorLine, Figure, Section, Skel } from '@/components/common/States';
import { ConnectButton } from '@/components/app/TopBar';
import { api } from '@/lib/api';
import { hubAmount, tokenPrice, useOracle, useReserves, type RegistryIndex } from '@/lib/data';
import { useTokenBalances } from '@/lib/balances';
import { hubWalletFor } from '@/lib/sdk';
import { cancelIntent, loadOrders, pollOrder, resubmit, saveOrder, PHASE_LABEL, type TrackedOrder } from '@/lib/intents';
import { useFamilyWallet } from '@/lib/wallet';
import { walletErrorMessage } from '@/lib/signer';
import { SHOWCASE_HOLDINGS, SHOWCASE_MM, SHOWCASE_ORDERS, useShowcase } from '@/lib/showcase';
import { fmtAgo, fmtNum, fmtUsd, shortAddr, unitsToNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { ChainFamily, IntentHistoryItem, MMPosition } from '@/lib/types';

/* ----------------------------------------------------------- local orders */

function subscribe(cb: () => void) {
  window.addEventListener('sodax-orders', cb);
  window.addEventListener('storage', cb);
  return () => {
    window.removeEventListener('sodax-orders', cb);
    window.removeEventListener('storage', cb);
  };
}
let cache: { raw: string | null; list: TrackedOrder[] } = { raw: null, list: [] };
function snapshot(): TrackedOrder[] {
  const raw = localStorage.getItem('sodax-terminal:orders:v1');
  if (raw !== cache.raw) cache = { raw, list: loadOrders() };
  return cache.list;
}
const EMPTY: TrackedOrder[] = [];
export function useLocalOrders() {
  return useSyncExternalStore(subscribe, snapshot, () => EMPTY);
}

const STATE_TONE: Record<string, string> = {
  settled: 'text-up',
  open: 'text-cherry-ink',
  failed: 'text-down',
  cancelled: 'text-z7',
};

/* ------------------------------------------------------------------ view */

export function PortfolioView({ registry }: { registry: RegistryIndex }) {
  const showcase = useShowcase();
  const { chains: connected, status } = useConnectedChains();
  const families = connected.map(c => c.chainType as ChainFamily);

  const accountChains = useMemo(
    () => registry.chains.filter(c => families.includes(c.type) && c.tokenCount > 0),
    [registry.chains, families],
  );
  const [chainKey, setChainKey] = useState<string | null>(null);
  const active = accountChains.find(c => c.key === chainKey) ?? accountChains.find(c => c.key === 'sonic') ?? accountChains[0] ?? null;
  const { address, provider } = useFamilyWallet(active?.type);

  if (showcase) return <ShowcasePortfolio registry={registry} />;

  if (status === 'ready' && connected.length === 0) {
    return (
      <div className="px-4 py-16">
        <EmptyState title="Connect a wallet to see your book" action={<ConnectButton />}>
          Balances, money-market positions, open limit orders and every intent you have sent show up here, per network.
        </EmptyState>
        <LocalOrders registry={registry} />
      </div>
    );
  }

  return (
    <div className="divide-y divide-hair">
      <div className="flex flex-wrap items-center gap-2 px-4 py-3">
        <span className="label mr-1">Account</span>
        {accountChains.map(c => (
          <button
            key={c.key}
            type="button"
            aria-pressed={active?.key === c.key}
            onClick={() => setChainKey(c.key)}
            className={cn(
              'flex h-7 items-center gap-1.5 rounded-[2px] border px-2 text-[11px]',
              active?.key === c.key ? 'border-z7 bg-z3 text-z10' : 'border-z4 text-z8 hover:text-z10',
            )}
          >
            <ChainIcon chainKey={c.key} size={12} />
            {c.name}
          </button>
        ))}
        {address && <span className="num ml-auto text-[11px] text-z8">{shortAddr(address, 8, 6)}</span>}
      </div>
      {active && address ? (
        <Account key={`${active.key}:${address}`} registry={registry} chainKey={active.key} family={active.type} address={address} provider={provider} />
      ) : (
        <div className="p-4">
          <Skel className="h-24 w-full" />
        </div>
      )}
      <LocalOrders registry={registry} />
    </div>
  );
}

function Account({
  registry,
  chainKey,
  family,
  address,
  provider,
}: {
  registry: RegistryIndex;
  chainKey: string;
  family: ChainFamily;
  address: string;
  provider: unknown;
}) {
  const tokens = registry.tokensByChain.get(chainKey) ?? [];
  const { data: book } = useOracle();
  const bal = useTokenBalances(family, address, tokens);
  const { data: reserves } = useReserves();

  const hub = useQuery({
    queryKey: ['hub-wallet', chainKey, address],
    staleTime: Infinity,
    retry: 1,
    queryFn: () => hubWalletFor(address, chainKey),
  });
  const position = useQuery({
    queryKey: ['mm-position', hub.data],
    enabled: Boolean(hub.data),
    refetchInterval: 60_000,
    queryFn: () => api<MMPosition>(`be/moneymarket/position/${hub.data}`),
  });
  const history = useQuery({
    queryKey: ['intent-history', hub.data],
    enabled: Boolean(hub.data),
    refetchInterval: 30_000,
    queryFn: () => api<{ items: IntentHistoryItem[]; total: number }>(`be/intent/user/${hub.data}`, { search: { limit: 50, offset: 0 } }),
  });

  const holdings = useMemo(() => {
    if (!bal.data) return [];
    return tokens
      .map(t => {
        const raw = bal.data[`${t.chainKey}:${t.address}`];
        if (!raw || raw === 0n) return null;
        const amount = unitsToNumber(raw, t.decimals);
        const price = tokenPrice(book, t);
        return { t, amount, usd: price === null ? null : amount * price };
      })
      .filter(Boolean)
      .sort((a, b) => (b!.usd ?? 0) - (a!.usd ?? 0)) as { t: (typeof tokens)[number]; amount: number; usd: number | null }[];
  }, [bal.data, tokens, book]);
  const walletUsd = holdings.reduce((s, h) => s + (h.usd ?? 0), 0);

  const mm = useMemo(() => {
    if (!position.data || !reserves) return null;
    const rows = position.data.positions
      .map(p => {
        const r = reserves.find(x => x.reserveAddress.toLowerCase() === p.reserveAddress.toLowerCase());
        const supplied = Number(p.aTokenBalance) / 1e18;
        const borrowed = Number(p.variableDebtTokenBalance) / 1e18;
        const price = r?.price ?? 0;
        return { symbol: r?.display ?? shortAddr(p.reserveAddress), supplied, borrowed, suppliedUsd: supplied * price, borrowedUsd: borrowed * price, apy: r?.supplyApy ?? 0, bapy: r?.borrowApy ?? 0 };
      })
      .filter(r => r.supplied > 0 || r.borrowed > 0);
    const sup = rows.reduce((s, r) => s + r.suppliedUsd, 0);
    const bor = rows.reduce((s, r) => s + r.borrowedUsd, 0);
    return { rows, sup, bor };
  }, [position.data, reserves]);

  const net = walletUsd + (mm ? mm.sup - mm.bor : 0);
  const total = walletUsd + (mm?.sup ?? 0);

  return (
    <>
      <div className="grid gap-6 px-4 py-6 md:grid-cols-[2fr_1fr_1fr]">
        <Figure
          size="xl"
          label="Net worth on this account"
          value={bal.isLoading ? '…' : fmtUsd(net)}
          parts={total > 0 ? [{ share: walletUsd / total, tone: 'ink' }, { share: (mm?.sup ?? 0) / total, tone: 'accent' }] : undefined}
          sub={total > 0 ? 'Wallet, then supplied, as a share of gross' : undefined}
        />
        <Figure label="Supplied" value={fmtUsd(mm?.sup ?? 0)} />
        <Figure label="Borrowed" value={fmtUsd(mm?.bor ?? 0)} sub={mm && mm.sup > 0 ? `${((mm.bor / mm.sup) * 100).toFixed(1)}% of collateral` : undefined} />
      </div>

      <Section title="Wallet" aside={<span className="num">{holdings.length} assets</span>}>
        {bal.isError ? (
          <ErrorLine className="m-4" onRetry={() => bal.refetch()}>
            Balances did not load for this network.
          </ErrorLine>
        ) : bal.isLoading ? (
          <div className="space-y-2 p-4">
            <Skel className="h-5 w-full" />
            <Skel className="h-5 w-4/5" />
          </div>
        ) : holdings.length === 0 ? (
          <EmptyState title="Nothing on this network">No balances among the {tokens.length} tokens SODAX lists here.</EmptyState>
        ) : (
          <table className="w-full border-collapse text-[12px]">
            <tbody>
              {holdings.map(h => (
                <tr key={h.t.address} className="border-b border-z2">
                  <td className="px-4 py-2">
                    <span className="flex items-center gap-2.5">
                      <TokenOnChain symbol={h.t.symbol} chainKey={h.t.chainKey} size={22} />
                      <span className="font-medium text-z10">{h.t.symbol}</span>
                      {h.t.isRwa && <span className="text-[10px] text-cherry-ink">Stock</span>}
                    </span>
                  </td>
                  <td className="num px-3 py-2 text-right text-z9">{fmtNum(h.amount)}</td>
                  <td className="num px-4 py-2 text-right text-z10">{fmtUsd(h.usd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      <Section title="Money market position" aside={hub.data ? <span className="num">Hub {shortAddr(hub.data)}</span> : undefined}>
        {hub.isError ? (
          <ErrorLine className="m-4">Could not derive your hub wallet for this network.</ErrorLine>
        ) : !mm ? (
          <div className="p-4">
            <Skel className="h-5 w-2/3" />
          </div>
        ) : mm.rows.length === 0 ? (
          <EmptyState title="No position">Supply from Earn to start earning on this account.</EmptyState>
        ) : (
          <table className="w-full border-collapse text-[12px]">
            <thead>
              <tr className="border-b border-hair text-left">
                <th className="label px-4 py-2 font-medium">Asset</th>
                <th className="label px-3 py-2 text-right font-medium">Supplied</th>
                <th className="label px-3 py-2 text-right font-medium">Borrowed</th>
              </tr>
            </thead>
            <tbody>
              {mm.rows.map(r => (
                <tr key={r.symbol} className="border-b border-z2">
                  <td className="px-4 py-2 font-medium text-z10">{r.symbol}</td>
                  <td className="num px-3 py-2 text-right text-z10">
                    {r.supplied > 0 ? `${fmtNum(r.supplied)} · ${fmtUsd(r.suppliedUsd)}` : '—'}
                  </td>
                  <td className="num px-3 py-2 text-right text-z9">{r.borrowed > 0 ? `${fmtNum(r.borrowed)} · ${fmtUsd(r.borrowedUsd)}` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      <Section title="Intents" aside={history.data ? <span className="num">{history.data.total} total</span> : undefined}>
        <IntentHistory registry={registry} items={history.data?.items} loading={history.isLoading || hub.isLoading} error={history.isError} family={family} provider={provider} chainKey={chainKey} onChange={() => history.refetch()} />
      </Section>
    </>
  );
}

function IntentHistory({
  registry,
  items,
  loading,
  error,
  family,
  provider,
  chainKey,
  onChange,
}: {
  registry: RegistryIndex;
  items?: IntentHistoryItem[];
  loading: boolean;
  error: boolean;
  family: ChainFamily;
  provider: unknown;
  chainKey: string;
  onChange: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const now = Date.now();
  if (error) return <ErrorLine className="m-4">Intent history did not load.</ErrorLine>;
  if (loading) return <div className="p-4"><Skel className="h-5 w-full" /></div>;
  if (!items || items.length === 0) return <EmptyState title="No intents yet">Swaps and limit orders you send from this account will be listed here.</EmptyState>;

  return (
    <>
      {err && <ErrorLine className="mx-4 mt-3">{err}</ErrorLine>}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[600px] border-collapse text-[12px]">
          <thead>
            <tr className="border-b border-hair text-left">
              <th className="label px-4 py-2 font-medium">Route</th>
              <th className="label px-3 py-2 text-right font-medium">In</th>
              <th className="label px-3 py-2 text-right font-medium">Min out</th>
              <th className="label px-3 py-2 font-medium">State</th>
              <th className="label px-3 py-2 text-right font-medium">Age</th>
              <th className="w-24" />
            </tr>
          </thead>
          <tbody>
            {items.map(it => {
              const i = hubAmount(registry, it.intent.inputToken, it.intent.inputAmount);
              const o = hubAmount(registry, it.intent.outputToken, it.intent.minOutputAmount);
              const cancelled = it.events?.some(e => /cancel/i.test(e.eventType));
              const state = it.open ? 'open' : cancelled ? 'cancelled' : 'settled';
              const src = registry.chainByRelay.get(String(it.intent.srcChain));
              const dst = registry.chainByRelay.get(String(it.intent.dstChain));
              return (
                <tr key={it.intentHash} className={cn('border-b border-z2', state === 'cancelled' && 'text-z7')}>
                  <td className="px-4 py-2">
                    <span className={cn('flex items-center gap-1.5', state === 'cancelled' && 'line-through decoration-z6')}>
                      {src && <ChainIcon chainKey={src.key} size={12} />}
                      {i.symbol} → {o.symbol}
                      {dst && <ChainIcon chainKey={dst.key} size={12} />}
                    </span>
                  </td>
                  <td className="num px-3 py-2 text-right">{fmtNum(i.value)}</td>
                  <td className="num px-3 py-2 text-right">{fmtNum(o.value)}</td>
                  <td className={cn('px-3 py-2 text-[11px] font-medium uppercase', STATE_TONE[state])}>{state}</td>
                  <td className="num px-3 py-2 text-right text-z8">{fmtAgo(new Date(it.createdAt).getTime(), now)}</td>
                  <td className="px-3 py-2 text-right">
                    {it.open && (
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={async () => {
                          setErr(null);
                          setBusy(it.intentHash);
                          try {
                            await cancelIntent({
                              srcChainKey: src?.key ?? chainKey,
                              intent: it.intent,
                              family,
                              provider,
                              evmChainId: (src && registry.chainByKey.get(src.key)?.evmChainId) ?? null,
                            });
                            onChange();
                          } catch (e) {
                            setErr(walletErrorMessage(e, 'Cancel failed.'));
                          } finally {
                            setBusy(null);
                          }
                        }}
                        className="h-6 rounded-[2px] border border-z5 px-2 text-[11px] text-z10 hover:border-down hover:text-down disabled:opacity-50"
                      >
                        {busy === it.intentHash ? 'Cancelling' : 'Cancel'}
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

/** Orders sent from this browser, tracked by source tx hash; resumes hand-offs that never reached SODAX. */
function LocalOrders({ registry, orders: given }: { registry: RegistryIndex; orders?: TrackedOrder[] }) {
  const local = useLocalOrders();
  const orders = given ?? local;
  const now = Date.now();

  useEffect(() => {
    if (given) return;
    const live = orders.filter(o => !['settled', 'failed', 'cancelled'].includes(o.phase));
    if (live.length === 0) return;
    const t = setTimeout(async () => {
      for (const o of live) {
        try {
          if (o.phase === 'submitting') await resubmit(o);
          saveOrder(await pollOrder(o));
        } catch {
          /* next tick */
        }
      }
    }, 5000);
    return () => clearTimeout(t);
  }, [orders, given]);

  if (orders.length === 0) return null;
  return (
    <Section title="Sent from this browser" aside={<span className="num">{orders.length}</span>}>
      <ul className="divide-y divide-z2">
        {orders.map(o => (
          <li key={o.id} className={cn('flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 text-[12px]', o.phase === 'cancelled' && 'text-z7')}>
            <span className="w-14 text-[11px] text-z8">{o.kind === 'limit' ? 'Limit' : o.kind === 'vault' ? 'Vault in' : o.kind === 'vaultWithdraw' ? 'Vault out' : 'Market'}</span>
            <span className={cn('min-w-[140px] flex-1 font-medium text-z10', o.phase === 'cancelled' && 'text-z7 line-through decoration-z6')}>{o.pair}</span>
            <span className="num text-z9">{o.amountIn}</span>
            <span className="num text-z8">min {o.minOut}</span>
            <span className="flex items-center gap-1 text-[11px] text-z8">
              <ChainIcon chainKey={o.srcChainKey} size={11} />
              {registry.chainByKey.get(o.srcChainKey)?.name}
            </span>
            <span className={cn('w-28 text-right text-[11px] font-medium uppercase', STATE_TONE[o.phase] ?? 'text-z9')}>{PHASE_LABEL[o.phase]}</span>
            <span className="num w-16 text-right text-[11px] text-z7">{fmtAgo(o.createdAt, now)}</span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function ShowcasePortfolio({ registry }: { registry: RegistryIndex }) {
  const wallet = SHOWCASE_HOLDINGS.reduce((s, h) => s + h.amount * h.price, 0);
  const net = wallet + SHOWCASE_MM.supplied - SHOWCASE_MM.borrowed;
  const gross = wallet + SHOWCASE_MM.supplied;
  return (
    <div className="divide-y divide-hair">
      <p className="px-4 py-2 text-[11px] text-caution">Showcase data. Connect a wallet outside showcase mode to see a real account.</p>
      <div className="grid gap-6 px-4 py-6 md:grid-cols-[2fr_1fr_1fr]">
        <Figure
          size="xl"
          label="Net worth"
          value={fmtUsd(net)}
          parts={[{ share: wallet / gross, tone: 'ink' }, { share: SHOWCASE_MM.supplied / gross, tone: 'accent' }]}
          sub="Wallet, then supplied, as a share of gross"
        />
        <Figure label="Supplied" value={fmtUsd(SHOWCASE_MM.supplied)} />
        <Figure label="Borrowed" value={fmtUsd(SHOWCASE_MM.borrowed)} sub={`${((SHOWCASE_MM.borrowed / SHOWCASE_MM.supplied) * 100).toFixed(1)}% of collateral`} />
      </div>
      <Section title="Wallet" aside={<span className="num">{SHOWCASE_HOLDINGS.length} assets across 4 networks</span>}>
        <table className="w-full border-collapse text-[12px]">
          <tbody>
            {SHOWCASE_HOLDINGS.map(h => (
              <tr key={h.symbol + h.chainKey} className="border-b border-z2">
                <td className="px-4 py-2">
                  <span className="flex items-center gap-2.5">
                    <TokenOnChain symbol={h.symbol} chainKey={h.chainKey} size={22} />
                    <span className="font-medium text-z10">{h.symbol}</span>
                    <span className="text-[11px] text-z8">{registry.chainByKey.get(h.chainKey)?.name}</span>
                  </span>
                </td>
                <td className="num px-3 py-2 text-right text-z9">{fmtNum(h.amount)}</td>
                <td className="num px-4 py-2 text-right text-z10">{fmtUsd(h.amount * h.price)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
      <LocalOrders registry={registry} orders={SHOWCASE_ORDERS} />
    </div>
  );
}
