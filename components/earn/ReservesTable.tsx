'use client';

import { useMemo, useState } from 'react';
import { TokenIcon } from '@/components/common/Icons';
import { ErrorLine, Skel } from '@/components/common/States';
import { useReserves, type Reserve } from '@/lib/data';
import { fmtPct, fmtUsd } from '@/lib/format';
import { cn } from '@/lib/utils';

type SortKey = 'suppliedUsd' | 'supplyApy' | 'borrowApy' | 'utilization';

export function ReservesTable({ onPick, compact }: { onPick?: (r: Reserve) => void; compact?: boolean }) {
  const { data, isLoading, isError, refetch } = useReserves();
  const [sort, setSort] = useState<SortKey>('suppliedUsd');
  const rows = useMemo(
    () => [...(data ?? [])].filter(r => r.supplied > 0 || r.borrowed > 0 || !r.isFrozen).sort((a, b) => ((b[sort] ?? -1) as number) - ((a[sort] ?? -1) as number)),
    [data, sort],
  );

  if (isError) return <ErrorLine onRetry={() => refetch()} className="m-4">Money-market reserves did not load from the SODAX API.</ErrorLine>;

  const Th = ({ k, children, className }: { k: SortKey; children: React.ReactNode; className?: string }) => (
    <th className={cn('px-3 py-2 text-right font-medium', className)}>
      <button type="button" onClick={() => setSort(k)} className={cn('label hover:text-z10', sort === k && 'text-z10')} aria-pressed={sort === k}>
        {children}
        {sort === k ? ' ↓' : ''}
      </button>
    </th>
  );

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[620px] border-collapse text-[12px]">
        <thead>
          <tr className="border-b border-hair text-left">
            <th className="label px-4 py-2 font-medium">Asset</th>
            <Th k="suppliedUsd">Supplied</Th>
            {!compact && <th className="label px-3 py-2 text-right font-medium">Borrowed</th>}
            <Th k="supplyApy">Supply APY</Th>
            <Th k="borrowApy">Borrow APY</Th>
            <Th k="utilization" className="w-[150px]">
              Utilization
            </Th>
            {onPick && <th className="w-20" />}
          </tr>
        </thead>
        <tbody>
          {isLoading &&
            Array.from({ length: 8 }).map((_, i) => (
              <tr key={i} className="border-b border-z2">
                <td colSpan={7} className="px-4 py-2.5">
                  <Skel className="h-4 w-full" />
                </td>
              </tr>
            ))}
          {rows.map(r => (
            <tr
              key={r.reserveAddress}
              className={cn('border-b border-z2', onPick && 'cursor-pointer hover:bg-z1')}
              onClick={onPick ? () => onPick(r) : undefined}
            >
              <td className="px-4 py-2">
                <span className="flex items-center gap-2">
                  <TokenIcon symbol={r.display} size={18} />
                  <span className="font-medium text-z10">{r.display}</span>
                  {r.isFrozen && <span className="text-[10px] text-caution">Frozen</span>}
                </span>
              </td>
              <td className="num px-3 py-2 text-right text-z10">{fmtUsd(r.suppliedUsd, { compact: true })}</td>
              {!compact && <td className="num px-3 py-2 text-right text-z9">{fmtUsd(r.borrowedUsd, { compact: true })}</td>}
              <td className="num px-3 py-2 text-right text-up">{fmtPct(r.supplyApy)}</td>
              <td className="num px-3 py-2 text-right text-z9">{r.isBorrowingEnabled ? fmtPct(r.borrowApy) : '—'}</td>
              <td className="px-3 py-2">
                <span className="flex items-center justify-end gap-2">
                  <span className="relative h-[3px] w-16 bg-z3" aria-hidden="true">
                    <span className={cn('absolute inset-y-0 left-0', r.utilization > 0.9 ? 'bg-caution' : 'bg-z8')} style={{ width: `${r.utilization * 100}%` }} />
                  </span>
                  <span className="num w-12 text-right text-z9">{fmtPct(r.utilization, 1)}</span>
                </span>
              </td>
              {onPick && (
                <td className="px-3 py-2 text-right">
                  <span className="text-[11px] text-z8">Manage</span>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
