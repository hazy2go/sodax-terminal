'use client';

import { useMemo } from 'react';
import { ChainIcon } from '@/components/common/Icons';
import { ErrorLine, Figure, Section, Skel } from '@/components/common/States';
import { ReservesTable } from '@/components/earn/ReservesTable';
import { groupStocks, hubAmount, useFilledCount, useOracle, useOrderbook, useReserves, ORDERBOOK_LIMIT, type RegistryIndex } from '@/lib/data';
import { fmtInt, fmtNum, fmtUsd, fmtDeadline } from '@/lib/format';

export function MarketsView({ registry }: { registry: RegistryIndex }) {
  const { data: reserves } = useReserves();
  const ob = useOrderbook();
  const filled = useFilledCount();
  const { data: book } = useOracle();

  const sup = reserves?.reduce((s, r) => s + (r.suppliedUsd ?? 0), 0) ?? null;
  const bor = reserves?.reduce((s, r) => s + (r.borrowedUsd ?? 0), 0) ?? null;
  const stocks = useMemo(() => groupStocks(registry), [registry]);
  const tradable = registry.chains.filter(c => c.tokenCount > 0).length;

  const routes = useMemo(() => {
    if (!ob.data) return [];
    const m = new Map<string, { from: string; to: string; src?: string; dst?: string; count: number; usd: number }>();
    for (const e of ob.data.data) {
      const d = e.intentData;
      const i = hubAmount(registry, d.inputToken, e.intentState.remainingInput || d.inputAmount);
      const o = hubAmount(registry, d.outputToken, d.minOutputAmount);
      const src = registry.chainByRelay.get(String(d.srcChain))?.key;
      const dst = registry.chainByRelay.get(String(d.dstChain))?.key;
      const k = `${i.symbol}>${o.symbol}>${src}>${dst}`;
      const price = book?.byAddress.get(d.inputToken.toLowerCase()) ?? book?.bySymbol.get(i.symbol.toUpperCase()) ?? 0;
      const row = m.get(k) ?? { from: i.symbol, to: o.symbol, src, dst, count: 0, usd: 0 };
      row.count += 1;
      row.usd += Number.isFinite(i.value) ? i.value * price : 0;
      m.set(k, row);
    }
    return [...m.values()].sort((a, b) => b.usd - a.usd || b.count - a.count).slice(0, 40);
  }, [ob.data, registry, book]);
  const restingUsd = routes.reduce((s, r) => s + r.usd, 0);

  const now = Date.now();

  return (
    <div className="divide-y divide-hair">
      <div className="grid grid-cols-1 gap-x-8 gap-y-8 px-4 py-6 sm:grid-cols-2 lg:grid-cols-[1.6fr_1fr_1fr_1fr]">
        <Figure
          size="lg"
          label="Money market, supplied"
          value={sup === null ? '…' : fmtUsd(sup, { compact: true })}
          parts={sup ? [{ share: (bor ?? 0) / sup, tone: 'accent' }, { share: 1 - (bor ?? 0) / sup, tone: 'muted' }] : undefined}
          sub={bor !== null && sup ? `${fmtUsd(bor, { compact: true })} borrowed, ${((bor / sup) * 100).toFixed(1)}% utilised` : undefined}
        />
        <Figure label="Orders resting" value={ob.data ? fmtInt(ob.data.total) : '…'} sub={ob.data ? `${fmtUsd(restingUsd, { compact: true })} in the newest ${Math.min(ORDERBOOK_LIMIT, ob.data.total)}` : undefined} />
        <Figure label="Intents filled" value={filled.data !== undefined ? fmtInt(filled.data) : '…'} sub="All time, SODAX solver network" />
        <Figure label="Stocks listed" value={fmtInt(stocks.length)} sub={`On ${new Set(stocks.flatMap(s => s.tokens.map(t => t.chainKey))).size} of ${tradable} trading networks`} />
      </div>

      <Section title="Order book by route" aside={<span>Open intents, largest first</span>}>
        {ob.isError ? (
          <ErrorLine className="m-4" onRetry={() => ob.refetch()}>
            The order book did not load.
          </ErrorLine>
        ) : ob.isLoading ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skel key={i} className="h-5 w-full" />
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] border-collapse text-[12px]">
              <thead>
                <tr className="border-b border-hair text-left">
                  <th className="label px-4 py-2 font-medium">Route</th>
                  <th className="label px-3 py-2 text-right font-medium">Orders</th>
                  <th className="label px-3 py-2 text-right font-medium">Notional</th>
                  <th className="label w-[34%] px-4 py-2 font-medium">Share</th>
                </tr>
              </thead>
              <tbody>
                {routes.map(r => (
                  <tr key={`${r.from}${r.to}${r.src}${r.dst}`} className="border-b border-z2">
                    <td className="px-4 py-2">
                      <span className="flex items-center gap-1.5 text-z10">
                        {r.src && <ChainIcon chainKey={r.src} size={12} />}
                        {r.from}
                        <span className="text-z7">→</span>
                        {r.to}
                        {r.dst && <ChainIcon chainKey={r.dst} size={12} />}
                      </span>
                    </td>
                    <td className="num px-3 py-2 text-right text-z9">{fmtInt(r.count)}</td>
                    <td className="num px-3 py-2 text-right text-z10">{fmtUsd(r.usd, { compact: true })}</td>
                    <td className="px-4 py-2">
                      <span className="block h-[3px] bg-z3">
                        <span className="block h-full bg-cherry" style={{ width: `${restingUsd ? (r.usd / restingUsd) * 100 : 0}%` }} />
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section title="Newest orders">
        {ob.data && (
          <ul className="divide-y divide-z2">
            {ob.data.data.slice(0, 12).map(e => {
              const d = e.intentData;
              const i = hubAmount(registry, d.inputToken, d.inputAmount);
              const o = hubAmount(registry, d.outputToken, d.minOutputAmount);
              return (
                <li key={d.intentHash} className="flex items-center gap-4 px-4 py-2 text-[12px]">
                  <span className="num w-28 text-z10">
                    {fmtNum(i.value)} {i.symbol}
                  </span>
                  <span className="text-z7">→</span>
                  <span className="num flex-1 text-z9">
                    ≥ {fmtNum(o.value)} {o.symbol}
                  </span>
                  <span className="num text-[11px] text-z8">{fmtDeadline(d.deadline, now)}</span>
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      <Section title="Money-market reserves">
        <ReservesTable />
      </Section>
    </div>
  );
}
