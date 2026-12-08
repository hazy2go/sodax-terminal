'use client';

import { useEffect, useState } from 'react';
import { PriceChart } from './PriceChart';
import { Ticket, type TicketMode } from './Ticket';
import { StockBoard } from './StockBoard';
import { tokenKey } from './TokenPicker';
import { ChainIcon } from '@/components/common/Icons';
import { stockTicker, type RegistryIndex } from '@/lib/data';
import { cleanSymbol } from '@/lib/format';
import type { RegistryToken } from '@/lib/types';

function find(reg: RegistryIndex, chain: string, symbol: string) {
  return reg.tokens.find(t => t.chainKey === chain && t.symbol === symbol) ?? null;
}

export function TradeView({ registry }: { registry: RegistryIndex }) {
  const [src, setSrc] = useState<RegistryToken | null>(() => find(registry, 'sonic', 'USDC') ?? registry.tokens[0] ?? null);
  const [dst, setDst] = useState<RegistryToken | null>(
    () => find(registry, 'solana', 'NVDAx') ?? registry.tokens.find(t => t.isRwa) ?? null,
  );
  const [mode, setMode] = useState<TicketMode>('market');

  // Keep the ticket out of a degenerate same-token state.
  useEffect(() => {
    if (src && dst && tokenKey(src) === tokenKey(dst)) setDst(null);
  }, [src, dst]);

  const subject = dst ?? src;
  const candidates = subject
    ? [subject.symbol, cleanSymbol(subject.symbol), subject.isRwa ? stockTicker(subject) : '', subject.isRwa ? `${stockTicker(subject)}x` : '']
    : [];
  const chain = subject ? registry.chainByKey.get(subject.chainKey) : undefined;

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="min-w-0 xl:border-r xl:border-hair">
        <div className="h-[clamp(300px,46vh,480px)] border-b border-hair">
          {subject ? (
            <PriceChart
              key={subject.symbol}
              title={
                <>
                  <span>{subject.isRwa ? stockTicker(subject) : cleanSymbol(subject.symbol)}</span>
                  <span className="font-normal text-z8">/ USD</span>
                </>
              }
              subtitle={
                <span className="flex items-center gap-1.5">
                  {subject.name.replace(/\s*•.*$/, '')}
                  {chain && (
                    <>
                      <span aria-hidden="true">·</span>
                      <ChainIcon chainKey={chain.key} size={11} /> {chain.name}
                    </>
                  )}
                  <span aria-hidden="true">·</span> SODAX oracle
                </span>
              }
              candidates={candidates}
            />
          ) : null}
        </div>
        <div className="hidden xl:block">
          <StockBoard registry={registry} selected={dst ? tokenKey(dst) : undefined} onPick={t => setDst(t)} />
        </div>
      </div>
      <aside className="min-w-0 border-b border-hair xl:border-b-0" aria-label="Order ticket">
        <Ticket registry={registry} src={src} dst={dst} setSrc={setSrc} setDst={setDst} mode={mode} setMode={setMode} />
      </aside>
      <div className="xl:hidden">
        <StockBoard
          registry={registry}
          selected={dst ? tokenKey(dst) : undefined}
          onPick={t => {
            setDst(t);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        />
      </div>
    </div>
  );
}
