'use client';

import { useMemo, useState } from 'react';
import {
  useReservesUsdFormat,
  useSodaxContext,
  useLeverageYieldEffectiveApr,
  type ReserveUsdFormat,
} from '@sodax/dapp-kit';
import type { LeverageYieldVault } from '@sodax/sdk';
import { isTokenAllowed } from '@/lib/config';
import { cleanSymbol, fmtPct, fmtUsd } from '@/lib/format';
import { matchReserve, rayToFraction } from '@/lib/leverage';
import { MMSheet } from './MMSheet';
import { LeverageVaults } from './LeverageVaults';
import { StakingPanel } from './StakingPanel';
import { InstrumentHeader, Section } from '@/components/instrument';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

/**
 * The levered rate for one reserve. A hook per row, because hooks can't run in a
 * loop — the same shape as `ChainBalances` in the portfolio instrument.
 */
function VaultApr({ vault }: { vault: LeverageYieldVault }) {
  const { data: apr, isLoading, isError } = useLeverageYieldEffectiveApr({
    params: { vault: vault.vault },
  });

  if (isLoading) return <Skeleton className="ml-auto h-3 w-10" />;
  if (isError || !apr) return <span className="text-muted-foreground">—</span>;

  const net = rayToFraction(apr.effectiveNetAprRay);
  // Signed, never arrowed: `effectiveNetAprRay` goes negative whenever the borrow
  // rate overtakes the supply rate, and a "boost" framing would lie in that state.
  return (
    <span className={net >= 0 ? 'text-viable' : 'text-energy'}>
      {net >= 0 ? '+' : ''}
      {fmtPct(net)}
    </span>
  );
}

export function EarnInstrument() {
  const { sodax } = useSodaxContext();
  const { data: reserves, isLoading } = useReservesUsdFormat();
  const [selected, setSelected] = useState<ReserveUsdFormat | null>(null);

  const markets = useMemo(() => {
    if (!reserves) return [];
    return reserves
      .filter(r => isTokenAllowed(cleanSymbol(r.symbol)))
      .slice()
      .sort((a, b) => Number(b.supplyAPY) - Number(a.supplyAPY));
  }, [reserves]);

  // Reserve → vault, keyed by the reserve row's own identity so the cell lookup
  // is a map read rather than a scan per row.
  const vaultByReserve = useMemo(() => {
    const out = new Map<string, LeverageYieldVault>();
    if (!reserves) return out;
    for (const v of sodax.leverageYield.listVaults()) {
      const r = matchReserve(v, reserves);
      if (r) out.set(r.underlyingAsset, v);
    }
    return out;
  }, [sodax, reserves]);

  return (
    <>
      <InstrumentHeader title="Earn">
        <Badge variant="outline" className="gap-1.5 border-flow/45 text-flow">
          <span className="size-1.5 rounded-full bg-flow" />
          Live
        </Badge>
      </InstrumentHeader>

      <LeverageVaults />

      <Section>
        <Table className="text-xs">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="label-micro h-8">Asset</TableHead>
              <TableHead className="label-micro h-8 text-right">Supply</TableHead>
              {/*
                Six columns overflow the instrument below `lg` and push the row
                action off-screen. The vault board directly above carries these
                same rates in full at that width, so the inline cross-reference
                is what gives way — not the money market's own columns.
              */}
              <TableHead className="label-micro h-8 text-right max-lg:hidden">
                Levered
              </TableHead>
              <TableHead className="label-micro h-8 text-right">Borrow</TableHead>
              <TableHead className="label-micro h-8 text-right">Supplied</TableHead>
              <TableHead className="h-8" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading &&
              Array.from({ length: 6 }).map((_, i) => (
                <TableRow key={i}>
                  <TableCell colSpan={6}>
                    <Skeleton className="h-4 w-full" />
                  </TableCell>
                </TableRow>
              ))}
            {markets.map(r => (
              <TableRow key={r.underlyingAsset}>
                <TableCell className="fig py-1.5">{cleanSymbol(r.symbol)}</TableCell>
                <TableCell className="fig py-1.5 text-right text-viable">
                  {fmtPct(r.supplyAPY)}
                </TableCell>
                <TableCell className="fig py-1.5 text-right max-lg:hidden">
                  {vaultByReserve.has(r.underlyingAsset) ? (
                    <VaultApr vault={vaultByReserve.get(r.underlyingAsset)!} />
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </TableCell>
                <TableCell className="fig py-1.5 text-right">
                  {fmtPct(r.variableBorrowAPY)}
                </TableCell>
                <TableCell className="fig py-1.5 text-right text-muted-foreground">
                  {fmtUsd(r.totalLiquidityUSD, { compact: true })}
                </TableCell>
                <TableCell className="py-1.5 text-right">
                  <Button
                    size="sm"
                    variant="outline"
                    className="label-micro h-6 px-2"
                    onClick={() => setSelected(r)}
                  >
                    Open
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
          </Table>
      </Section>

      <Section>
        <StakingPanel />
      </Section>

      {selected && <MMSheet reserve={selected} onClose={() => setSelected(null)} />}
    </>
  );
}
