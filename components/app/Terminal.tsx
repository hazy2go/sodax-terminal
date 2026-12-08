'use client';

import { useCallback } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useWalletReady } from '@/app/providers';
import { useRegistry } from '@/lib/data';
import { ShowcaseContext } from '@/lib/showcase';
import { Skel, ErrorLine } from '@/components/common/States';
import { Wordmark } from '@/components/brand/Logo';
import { TopBar, BottomTabs, TABS, type TabId } from './TopBar';
import { TradeView } from '@/components/trade/TradeView';
import { EarnView } from '@/components/earn/EarnView';
import { PortfolioView } from '@/components/portfolio/PortfolioView';
import { MarketsView } from '@/components/markets/MarketsView';

function Loading() {
  return (
    <div className="min-h-dvh">
      <div className="flex h-12 items-center border-b border-hair px-4">
        <Wordmark />
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-[1fr_380px]">
        <Skel className="m-4 h-[420px]" />
        <Skel className="m-4 h-[420px]" />
      </div>
    </div>
  );
}

export function Terminal() {
  const ready = useWalletReady();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const tab = (TABS.find(t => t.id === params.get('tab'))?.id ?? 'trade') as TabId;
  const showcase = params.get('showcase') === '1';
  const registry = useRegistry();

  const setTab = useCallback(
    (t: TabId) => {
      const next = new URLSearchParams(params);
      if (t === 'trade') next.delete('tab');
      else next.set('tab', t);
      router.replace(`${pathname}${next.size ? `?${next}` : ''}`, { scroll: false });
    },
    [params, pathname, router],
  );

  if (!ready || registry.isLoading) return <Loading />;

  return (
    <ShowcaseContext.Provider value={showcase}>
      <div className="min-h-dvh pb-16 md:pb-0">
        <TopBar tab={tab} onTab={setTab} showcase={showcase} />
        <main id="main">
          {registry.isError || !registry.data ? (
            <ErrorLine className="m-4" onRetry={() => registry.refetch()}>
              Networks and tokens did not load from the SODAX API. The terminal needs them to quote.
            </ErrorLine>
          ) : tab === 'trade' ? (
            <TradeView registry={registry.data} />
          ) : tab === 'earn' ? (
            <EarnView registry={registry.data} />
          ) : tab === 'portfolio' ? (
            <PortfolioView registry={registry.data} />
          ) : (
            <MarketsView registry={registry.data} />
          )}
        </main>
        <BottomTabs tab={tab} onTab={setTab} />
      </div>
    </ShowcaseContext.Provider>
  );
}
