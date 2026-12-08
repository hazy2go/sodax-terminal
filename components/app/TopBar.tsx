'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useConnectedChains } from '@sodax/wallet-sdk-react';
import { Wordmark } from '@/components/brand/Logo';
import { useOracle } from '@/lib/data';
import { cn } from '@/lib/utils';
import { ConnectSheet } from './ConnectSheet';
import type { ChainFamily } from '@/lib/types';

export const TABS = [
  { id: 'trade', label: 'Trade' },
  { id: 'earn', label: 'Earn' },
  { id: 'portfolio', label: 'Portfolio' },
  { id: 'markets', label: 'Markets' },
] as const;
export type TabId = (typeof TABS)[number]['id'];

function OracleClock() {
  const { data, isError } = useOracle();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const age = data ? Math.max(0, Math.round((now - data.updatedAt) / 1000)) : null;
  const stale = isError || (age !== null && age > 120);
  return (
    <span className="hidden items-center gap-2 text-[11px] text-z8 lg:flex" title="Age of the latest SODAX oracle print">
      <span className={cn('size-1.5 rounded-full', stale ? 'bg-caution' : 'bg-up')} aria-hidden="true" />
      Oracle
      <span className="num text-z9">{age === null ? '—' : age < 60 ? `${age}s` : `${Math.round(age / 60)}m`}</span>
    </span>
  );
}

export function ConnectButton({ family, label, className }: { family?: ChainFamily; label?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const { chains, total, status } = useConnectedChains();
  const first = chains[0];
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          'flex h-8 items-center gap-2 rounded-[2px] border px-3 text-[12px] font-medium transition-colors',
          total > 0 ? 'border-z5 bg-z2 text-z10 hover:border-z7' : 'border-transparent bg-z10 text-z0 hover:bg-z9',
          className,
        )}
      >
        {label ? (
          label
        ) : status !== 'ready' ? (
          <span className="text-z8">Wallets</span>
        ) : total > 0 ? (
          <>
            <span className="size-1.5 rounded-full bg-up" aria-hidden="true" />
            <span className="num">{first?.account?.address ? `${first.account.address.slice(0, 5)}…${first.account.address.slice(-4)}` : 'Connected'}</span>
            {total > 1 && <span className="num text-z8">+{total - 1}</span>}
          </>
        ) : (
          'Connect'
        )}
      </button>
      <ConnectSheet open={open} onOpenChange={setOpen} initialFamily={family} />
    </>
  );
}

export function TopBar({ tab, onTab, showcase }: { tab: TabId; onTab: (t: TabId) => void; showcase: boolean }) {
  return (
    <header className="sticky top-0 z-40 border-b border-hair bg-z0/95 backdrop-blur-[2px]">
      <div className="flex h-12 items-center gap-6 px-4">
        <Link href="/" aria-label="SODAX Terminal home" className="shrink-0">
          <Wordmark />
        </Link>
        <nav className="hidden h-full items-stretch md:flex" aria-label="Terminal sections">
          {TABS.map(t => (
            <button
              key={t.id}
              type="button"
              onClick={() => onTab(t.id)}
              aria-current={tab === t.id ? 'page' : undefined}
              className={cn(
                'relative px-3 text-[13px] transition-colors',
                tab === t.id ? 'text-z10' : 'text-z8 hover:text-z10',
              )}
            >
              {t.label}
              {tab === t.id && <span className="absolute inset-x-3 -bottom-px h-px bg-z10" aria-hidden="true" />}
            </button>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-4">
          {showcase && (
            <span className="border border-caution/60 px-1.5 py-0.5 text-[11px] font-medium text-caution" title="Sample data, nothing is signed">
              Showcase
            </span>
          )}
          <OracleClock />
          <ConnectButton />
        </div>
      </div>
    </header>
  );
}

/** Mobile: the four sections live in a bottom bar, thumb-reachable. */
export function BottomTabs({ tab, onTab }: { tab: TabId; onTab: (t: TabId) => void }) {
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-t border-hair bg-z0/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-[2px] md:hidden"
      aria-label="Terminal sections"
    >
      {TABS.map(t => (
        <button
          key={t.id}
          type="button"
          onClick={() => onTab(t.id)}
          aria-current={tab === t.id ? 'page' : undefined}
          className={cn('relative h-12 text-[12px] font-medium', tab === t.id ? 'text-z10' : 'text-z8')}
        >
          {tab === t.id && <span className="absolute inset-x-6 top-0 h-px bg-cherry" aria-hidden="true" />}
          {t.label}
        </button>
      ))}
    </nav>
  );
}
