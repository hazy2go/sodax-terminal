'use client';

import { useMemo, useState } from 'react';
import { ChainIcon, TokenIcon } from '@/components/common/Icons';
import { Section } from '@/components/common/States';
import { groupStocks, tokenPrice, useOracle, type RegistryIndex } from '@/lib/data';
import { fmtPrice, fmtInt } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { RegistryToken } from '@/lib/types';
import { tokenKey } from './TokenPicker';

/**
 * Every tokenized stock the API serves, one row per underlying, one chip per
 * chain it trades on. Click a chip to put that listing on the ticket.
 */
export function StockBoard({ registry, selected, onPick }: { registry: RegistryIndex; selected?: string; onPick: (t: RegistryToken) => void }) {
  const groups = useMemo(() => groupStocks(registry), [registry]);
  const { data: book } = useOracle();
  const [q, setQ] = useState('');
  const [chain, setChain] = useState<string | null>(null);

  const chains = useMemo(() => {
    const m = new Map<string, number>();
    for (const g of groups) for (const t of g.tokens) m.set(t.chainKey, (m.get(t.chainKey) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [groups]);
  const listings = groups.reduce((n, g) => n + g.tokens.length, 0);

  const rows = groups.filter(g => {
    if (chain && !g.tokens.some(t => t.chainKey === chain)) return false;
    const n = q.trim().toLowerCase();
    return !n || g.ticker.toLowerCase().includes(n) || g.name.toLowerCase().includes(n);
  });

  return (
    <Section
      title="Stocks"
      aside={
        <span className="num">
          {fmtInt(groups.length)} names · {fmtInt(listings)} listings · {chains.length} networks
        </span>
      }
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-hair px-4 py-2">
        <input
          value={q}
          onChange={e => setQ(e.target.value)}
          placeholder="Filter stocks"
          aria-label="Filter stocks"
          className="h-7 w-40 rounded-[2px] border border-z5 bg-z0 px-2 text-[12px] text-z10 outline-none placeholder:text-z7 focus:border-z8"
        />
        <div className="flex flex-wrap gap-1" role="group" aria-label="Filter by network">
          <button
            type="button"
            aria-pressed={chain === null}
            onClick={() => setChain(null)}
            className={cn('h-7 rounded-[2px] px-2 text-[11px]', chain === null ? 'bg-z4 text-z10' : 'text-z8 hover:text-z10')}
          >
            All
          </button>
          {chains.map(([k, n]) => (
            <button
              key={k}
              type="button"
              aria-pressed={chain === k}
              onClick={() => setChain(chain === k ? null : k)}
              className={cn('flex h-7 items-center gap-1.5 rounded-[2px] px-2 text-[11px]', chain === k ? 'bg-z4 text-z10' : 'text-z8 hover:text-z10')}
            >
              <ChainIcon chainKey={k} size={12} />
              {registry.chainByKey.get(k)?.name ?? k}
              <span className="num text-z7">{n}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="max-h-[440px] overflow-y-auto">
        <table className="w-full border-collapse text-[12px]">
          <thead className="sticky top-0 z-10 bg-z0">
            <tr className="border-b border-hair text-left">
              <th className="label px-4 py-2 font-medium">Name</th>
              <th className="label px-2 py-2 text-right font-medium">Oracle</th>
              <th className="label px-4 py-2 font-medium">Trade on</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={3} className="px-4 py-6 text-z8">
                  No stock matches. Clear the filter to see all {groups.length}.
                </td>
              </tr>
            )}
            {rows.map(g => {
              const price = tokenPrice(book, g.tokens.find(t => t.chainKey === 'sonic') ?? g.tokens[0]);
              return (
                <tr key={g.ticker} className="border-b border-z2 hover:bg-z1">
                  <td className="px-4 py-2">
                    <span className="flex items-center gap-2.5">
                      <TokenIcon symbol={g.tokens[0].symbol} size={20} />
                      <span className="min-w-0">
                        <span className="block font-semibold text-z10">{g.ticker}</span>
                        <span className="block max-w-[26ch] truncate text-[11px] text-z8">{g.name}</span>
                      </span>
                    </span>
                  </td>
                  <td className="num px-2 py-2 text-right text-z10">{fmtPrice(price)}</td>
                  <td className="px-4 py-2">
                    <span className="flex flex-wrap gap-1">
                      {g.tokens
                        .filter(t => !chain || t.chainKey === chain)
                        .map(t => {
                          const on = selected === tokenKey(t);
                          return (
                            <button
                              key={tokenKey(t)}
                              type="button"
                              onClick={() => onPick(t)}
                              title={`Buy ${t.symbol} on ${registry.chainByKey.get(t.chainKey)?.name ?? t.chainKey}`}
                              className={cn(
                                'flex h-6 items-center gap-1 rounded-[2px] border px-1.5 text-[11px] transition-colors',
                                on ? 'border-cherry bg-cherry/15 text-z10' : 'border-z4 text-z9 hover:border-z7 hover:text-z10',
                              )}
                            >
                              <ChainIcon chainKey={t.chainKey} size={12} />
                              <span className="hidden lg:inline">{registry.chainByKey.get(t.chainKey)?.name ?? t.chainKey}</span>
                              <span className="lg:hidden">{t.symbol}</span>
                            </button>
                          );
                        })}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Section>
  );
}
