'use client';

import dynamic from 'next/dynamic';
import { useMemo, useState } from 'react';
import { useCandles, useOracleSymbols } from '@/lib/data';
import { fmtPct, fmtPrice } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Skel } from '@/components/common/States';

const ReactECharts = dynamic(() => import('echarts-for-react'), { ssr: false, loading: () => <Skel className="h-full w-full" /> });

const INTERVALS = [
  { id: '5m', label: '12H' },
  { id: '1h', label: '10D' },
  { id: '1d', label: '6M' },
] as const;

const css = (v: string) => (typeof window === 'undefined' ? '#888' : getComputedStyle(document.documentElement).getPropertyValue(v).trim() || '#888');

/** Resolves a token symbol to the oracle's candle symbol (TSLAx and TSLA share a feed when only one exists). */
export function candleSymbol(symbols: Set<string> | undefined, candidates: string[]): string | null {
  if (!symbols) return null;
  for (const c of candidates) if (c && symbols.has(c)) return c;
  for (const c of candidates) {
    const up = c?.toUpperCase();
    if (up && symbols.has(up)) return up;
  }
  return null;
}

export function PriceChart({ title, subtitle, candidates }: { title: React.ReactNode; subtitle?: React.ReactNode; candidates: string[] }) {
  const [interval, setInterval] = useState<'5m' | '1h' | '1d'>('1h');
  const { data: symbols } = useOracleSymbols();
  const symbol = candleSymbol(symbols, candidates);
  const { data: candles, isLoading, isError, refetch } = useCandles(symbol, interval);

  const stats = useMemo(() => {
    if (!candles || candles.length === 0) return null;
    const first = Number(candles[0].open);
    const last = Number(candles[candles.length - 1].close);
    let hi = -Infinity;
    let lo = Infinity;
    for (const c of candles) {
      hi = Math.max(hi, Number(c.high));
      lo = Math.min(lo, Number(c.low));
    }
    return { last, change: first > 0 ? last / first - 1 : 0, hi, lo };
  }, [candles]);

  const option = useMemo(() => {
    if (!candles) return null;
    const up = css('--up');
    const down = css('--down');
    const z4 = css('--z4');
    const z7 = css('--z7');
    const mono = 'Geist Mono, ui-monospace, monospace';
    return {
      animation: false,
      grid: { left: 8, right: 64, top: 12, bottom: 28 },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'cross', lineStyle: { color: z7, width: 1 }, crossStyle: { color: z7 }, label: { backgroundColor: css('--z3'), color: css('--z10'), fontFamily: mono, fontSize: 11 } },
        backgroundColor: css('--z2'),
        borderColor: z4,
        borderRadius: 2,
        textStyle: { color: css('--z10'), fontFamily: mono, fontSize: 11 },
        formatter: (ps: { data: number[]; axisValueLabel: string }[]) => {
          const d = ps[0]?.data;
          if (!d) return '';
          const [, o, c, l, h] = d;
          return `${ps[0].axisValueLabel}<br/>O ${fmtPrice(o)}  H ${fmtPrice(h)}<br/>L ${fmtPrice(l)}  C ${fmtPrice(c)}`;
        },
      },
      xAxis: {
        type: 'category',
        data: candles.map(c => {
          const d = new Date(c.timestamp * 1000);
          return interval === '1d'
            ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
            : d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
        }),
        axisLine: { lineStyle: { color: z4 } },
        axisTick: { show: false },
        axisLabel: { color: z7, fontFamily: mono, fontSize: 10, hideOverlap: true },
      },
      yAxis: {
        scale: true,
        position: 'right',
        splitLine: { lineStyle: { color: css('--z2') } },
        axisLabel: { color: z7, fontFamily: mono, fontSize: 10, formatter: (v: number) => fmtPrice(v).replace('$', '') },
      },
      series: [
        {
          type: 'candlestick',
          data: candles.map(c => [Number(c.open), Number(c.close), Number(c.low), Number(c.high)]),
          itemStyle: { color: up, color0: down, borderColor: up, borderColor0: down },
          barMaxWidth: 9,
        },
      ],
    };
  }, [candles, interval]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-2 px-4 pt-4 pb-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-z10">{title}</div>
          {subtitle && <div className="mt-0.5 text-[11px] text-z8">{subtitle}</div>}
        </div>
        {stats && (
          <div className="flex items-end gap-5">
            <span className="num text-[22px] leading-none font-semibold tracking-[-0.02em] text-z10">{fmtPrice(stats.last)}</span>
            <span className={cn('num text-[12px]', stats.change >= 0 ? 'text-up' : 'text-down')}>{fmtPct(stats.change, 2, { sign: true })}</span>
            <span className="num hidden text-[11px] text-z8 sm:inline">
              H {fmtPrice(stats.hi)} · L {fmtPrice(stats.lo)}
            </span>
          </div>
        )}
        <div className="ml-auto flex gap-px bg-z3 p-px" role="group" aria-label="Chart range">
          {INTERVALS.map(i => (
            <button
              key={i.id}
              type="button"
              aria-pressed={interval === i.id}
              onClick={() => setInterval(i.id)}
              className={cn('num h-6 px-2 text-[11px]', interval === i.id ? 'bg-z5 text-z10' : 'bg-z1 text-z8 hover:text-z10')}
            >
              {i.label}
            </button>
          ))}
        </div>
      </div>
      <div className="relative min-h-[220px] flex-1">
        {!symbol && symbols ? (
          <p className="absolute inset-0 grid place-items-center px-6 text-center text-[12px] text-z8">The SODAX oracle has no price history for this asset yet.</p>
        ) : isError ? (
          <div className="absolute inset-0 grid place-items-center text-[12px] text-z8">
            <button type="button" onClick={() => refetch()} className="underline underline-offset-2 hover:text-z10">
              Price history did not load. Retry
            </button>
          </div>
        ) : isLoading || !option ? (
          <Skel className="absolute inset-3" />
        ) : candles && candles.length === 0 ? (
          <p className="absolute inset-0 grid place-items-center text-[12px] text-z8">No trades printed in this window.</p>
        ) : (
          <ReactECharts option={option} notMerge style={{ position: 'absolute', inset: 0, height: '100%', width: '100%' }} opts={{ renderer: 'canvas' }} />
        )}
      </div>
    </div>
  );
}
