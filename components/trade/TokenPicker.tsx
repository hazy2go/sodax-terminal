'use client';

import { useMemo, useState } from 'react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { ChainIcon, TokenOnChain } from '@/components/common/Icons';
import { tokenPrice, useOracle, type RegistryIndex } from '@/lib/data';
import { fmtPrice } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { RegistryToken } from '@/lib/types';
import { Search } from 'lucide-react';

export const tokenKey = (t: Pick<RegistryToken, 'chainKey' | 'address'>) => `${t.chainKey}:${t.address}`;

/**
 * Chains down the left (every network the API serves, with token counts),
 * tokens on the right. "Stocks" narrows to RWA tokens across all chains.
 */
export function TokenPicker({
  open,
  onOpenChange,
  registry,
  onPick,
  title,
  initialChain,
  stocksOnly: stocksDefault = false,
  exclude,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  registry: RegistryIndex;
  onPick: (t: RegistryToken) => void;
  title: string;
  initialChain?: string | null;
  stocksOnly?: boolean;
  exclude?: string;
}) {
  const [chain, setChain] = useState<string | null>(initialChain ?? null);
  const [q, setQ] = useState('');
  const [stocks, setStocks] = useState(stocksDefault);
  const { data: book } = useOracle();

  const chains = useMemo(
    () => [...registry.chains].sort((a, b) => b.tokenCount - a.tokenCount || a.name.localeCompare(b.name)),
    [registry.chains],
  );

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return registry.tokens
      .filter(t => (chain ? t.chainKey === chain : true))
      .filter(t => (stocks ? t.isRwa : true))
      .filter(t => tokenKey(t) !== exclude)
      .filter(
        t =>
          !needle ||
          t.symbol.toLowerCase().includes(needle) ||
          t.name.toLowerCase().includes(needle) ||
          t.address.toLowerCase() === needle,
      )
      .sort((a, b) => {
        if (needle) {
          const ea = a.symbol.toLowerCase() === needle ? 0 : 1;
          const eb = b.symbol.toLowerCase() === needle ? 0 : 1;
          if (ea !== eb) return ea - eb;
        }
        return a.symbol.localeCompare(b.symbol) || a.chainKey.localeCompare(b.chainKey);
      })
      .slice(0, 300);
  }, [registry.tokens, chain, stocks, q, exclude]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton
        className="grid h-[min(620px,88dvh)] w-[min(720px,calc(100vw-1.5rem))] max-w-none grid-rows-[auto_auto_1fr] gap-0 overflow-hidden rounded-[3px] border border-z5 bg-z1 p-0 sm:max-w-none"
      >
        <div className="flex items-center gap-3 border-b border-hair px-4 py-3">
          <DialogTitle className="text-[14px] font-semibold text-z10">{title}</DialogTitle>
        </div>
        <div className="flex items-center gap-2 border-b border-hair px-4 py-2">
          <Search className="size-4 text-z7" aria-hidden="true" />
          <input
            autoFocus
            value={q}
            onChange={e => setQ(e.target.value)}
            placeholder="Symbol, name or address"
            aria-label="Search tokens"
            className="h-8 flex-1 bg-transparent text-[13px] text-z10 outline-none placeholder:text-z7"
          />
          <button
            type="button"
            aria-pressed={stocks}
            onClick={() => setStocks(s => !s)}
            className={cn(
              'h-7 rounded-[2px] border px-2.5 text-[12px]',
              stocks ? 'border-cherry bg-cherry/15 text-z10' : 'border-z5 text-z8 hover:text-z10',
            )}
          >
            Stocks
          </button>
        </div>
        <div className="grid min-h-0 grid-cols-1 sm:grid-cols-[190px_1fr]">
          <ul className="flex min-h-0 gap-px overflow-x-auto border-b border-hair sm:block sm:overflow-y-auto sm:border-r sm:border-b-0" aria-label="Networks">
            <li className="shrink-0">
              <button
                type="button"
                onClick={() => setChain(null)}
                className={cn('flex w-full items-center gap-2 px-3 py-2 text-left text-[12px] whitespace-nowrap', chain === null ? 'bg-z3 text-z10' : 'text-z8 hover:bg-z2 hover:text-z10')}
              >
                <span className="flex-1">All networks</span>
                <span className="num hidden text-[11px] text-z7 sm:inline">{registry.tokens.length}</span>
              </button>
            </li>
            {chains.map(c => (
              <li key={c.key} className="shrink-0">
                <button
                  type="button"
                  onClick={() => setChain(c.key)}
                  disabled={c.tokenCount === 0}
                  title={c.tokenCount === 0 ? 'No swap tokens listed on this network yet' : undefined}
                  className={cn(
                    'flex w-full items-center gap-2 px-3 py-2 text-left text-[12px] whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-40',
                    chain === c.key ? 'bg-z3 text-z10' : 'text-z8 hover:bg-z2 hover:text-z10',
                  )}
                >
                  <ChainIcon chainKey={c.key} name={c.name} />
                  <span className="flex-1">{c.name}</span>
                  <span className="num hidden text-[11px] text-z7 sm:inline">{c.tokenCount}</span>
                </button>
              </li>
            ))}
          </ul>
          <ul className="min-h-0 overflow-y-auto" aria-label="Tokens">
            {list.length === 0 && (
              <li className="px-4 py-8 text-[12px] text-z8">
                {stocks ? 'No stocks on this network. Pick another network or All networks.' : 'Nothing matches that search.'}
              </li>
            )}
            {list.map(t => {
              const p = tokenPrice(book, t);
              return (
                <li key={tokenKey(t)}>
                  <button
                    type="button"
                    onClick={() => {
                      onPick(t);
                      onOpenChange(false);
                    }}
                    className="flex w-full items-center gap-3 px-4 py-2 text-left hover:bg-z2 focus-visible:bg-z2"
                  >
                    <TokenOnChain symbol={t.symbol} chainKey={t.chainKey} size={26} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2 text-[13px] font-medium text-z10">
                        {t.symbol}
                        {t.isRwa && <span className="text-[10px] font-medium text-cherry-ink">Stock</span>}
                      </span>
                      <span className="block truncate text-[11px] text-z8">
                        {t.name.replace(/\s*•.*$/, '')} · {registry.chainByKey.get(t.chainKey)?.name ?? t.chainKey}
                      </span>
                    </span>
                    <span className="num text-[12px] text-z9">{p !== null ? fmtPrice(p) : ''}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </DialogContent>
    </Dialog>
  );
}
