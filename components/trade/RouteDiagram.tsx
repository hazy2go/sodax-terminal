'use client';

import { ChainIcon } from '@/components/common/Icons';
import { cn } from '@/lib/utils';

/**
 * Every SODAX intent settles through the Sonic hub. The diagram draws that:
 * source, hub, destination. When a quote lands, the route lights up, left to
 * right, in the accent.
 */
export function RouteDiagram({
  from,
  to,
  lit,
  busy,
  note,
}: {
  from: { key: string; name: string } | null;
  to: { key: string; name: string } | null;
  lit: boolean;
  busy?: boolean;
  note?: React.ReactNode;
}) {
  const Node = ({ c, align }: { c: { key: string; name: string } | null; align: 'start' | 'end' }) => (
    <span className={cn('flex min-w-0 items-center gap-1.5 text-[11px]', align === 'end' && 'flex-row-reverse text-right')}>
      {c ? <ChainIcon chainKey={c.key} name={c.name} size={14} /> : <span className="size-3.5 rounded-[2px] border border-z5" />}
      <span className="truncate text-z9">{c?.name ?? 'Choose'}</span>
    </span>
  );
  const Wire = ({ delay }: { delay: number }) => (
    <span className="relative mx-2 h-px flex-1 bg-z5" aria-hidden="true">
      <span
        className={cn(
          'absolute inset-0 origin-left bg-cherry transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]',
          lit ? 'scale-x-100' : 'scale-x-0',
          busy && !lit && 'animate-pulse bg-z7 scale-x-100',
        )}
        style={{ transitionDelay: lit ? `${delay}ms` : '0ms' }}
      />
    </span>
  );
  return (
    <div className="border-y border-hair px-4 py-3" aria-label={`Route: ${from?.name ?? '?'} to Sonic hub to ${to?.name ?? '?'}`}>
      <div className="flex items-center">
        <Node c={from} align="start" />
        <Wire delay={0} />
        <span className="flex shrink-0 flex-col items-center gap-1">
          <span
            className={cn('size-2.5 transition-colors duration-300', lit ? 'bg-cherry' : 'bg-z6')}
            style={{ transitionDelay: lit ? '260ms' : '0ms' }}
          />
        </span>
        <Wire delay={300} />
        <Node c={to} align="end" />
      </div>
      <div className="mt-1.5 flex justify-center text-[10px] text-z7">Sonic hub · intent filled by solvers</div>
      {note && <div className="mt-2 text-[11px] text-z8">{note}</div>}
    </div>
  );
}
