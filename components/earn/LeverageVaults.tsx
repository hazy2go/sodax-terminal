'use client';

import { useMemo, useState } from 'react';
import {
  useSodaxContext,
  useLeverageYieldEffectiveApr,
  useLeverageYieldTotalAssets,
} from '@sodax/dapp-kit';
import type { LeverageYieldVault } from '@sodax/sdk';
import { fmtAmount, fmtPct } from '@/lib/format';
import {
  fmtBps,
  fmtMultiplier,
  rayToFraction,
  vaultAssetSymbol,
} from '@/lib/leverage';
import { InstrumentHeader, Note, Readout } from '@/components/instrument';
import { LeverageDepositSheet } from './LeverageDepositSheet';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';

/**
 * One leverage vault, with the arithmetic that produces its headline rate laid out
 * rather than asserted. The breakdown is not decoration: for every vault currently
 * deployed the AAVE-only leg is *negative* — the borrow rate exceeds the supply
 * rate — and the whole positive result comes from the LSD's staking yield. A lone
 * "8.00%" would read as coming from nowhere.
 */
function VaultCard({
  vault,
  onDeposit,
}: {
  vault: LeverageYieldVault;
  onDeposit: () => void;
}) {
  const { data: apr, isLoading, isError } = useLeverageYieldEffectiveApr({
    params: { vault: vault.vault },
  });
  const { data: tvl } = useLeverageYieldTotalAssets({ params: { vault: vault.vault } });

  const underlying = vaultAssetSymbol(vault);
  const net = apr ? rayToFraction(apr.effectiveNetAprRay) : null;
  const aaveOnly = apr ? rayToFraction(apr.netAprRay) : null;

  return (
    <div className="border border-border p-2.5">
      <div className="flex items-baseline justify-between gap-2">
        <div className="flex items-baseline gap-2">
          <span className="fig text-xs text-foreground">{vault.name}</span>
          <span className="label-micro">{underlying}</span>
        </div>
        {isLoading && <Skeleton className="h-4 w-14" />}
        {isError && <span className="fig text-xs text-muted-foreground">—</span>}
        {net !== null && (
          <span className={`fig text-xs ${net >= 0 ? 'text-viable' : 'text-energy'}`}>
            {net >= 0 ? '+' : ''}
            {fmtPct(net)}
          </span>
        )}
      </div>

      {apr && (
        <dl className="mt-2 flex flex-col gap-1">
          <Readout
            k={`Staking · ${apr.lsdApr.label}`}
            v={`${fmtPct(rayToFraction(apr.lsdApr.aprRay))}${apr.lsdApr.stale ? ' est.' : ''}`}
          />
          <Readout k="Lending supply" v={fmtPct(rayToFraction(apr.supplyAprRay))} />
          <Readout k="Borrow rate" v={fmtPct(rayToFraction(apr.borrowAprRay))} />
          <Readout k="Leverage" v={fmtMultiplier(apr.leverageMultiplierWad)} />
          <Readout k="Target LTV" v={fmtBps(apr.targetLtvBps)} />
          {/*
            The AAVE-only leg, before the staking yield is folded into the supply
            side. It is negative on every deployed vault — the loop borrows dearer
            than it lends — so the headline rate is the staking yield carrying the
            leverage. Printing only the headline would hide where the money comes
            from, and which rate has to move for it to invert.
          */}
          <Readout
            k="Excl. staking"
            v={fmtPct(aaveOnly ?? 0)}
            tone={aaveOnly !== null && aaveOnly < 0 ? 'down' : 'up'}
          />
          <Readout
            k="Vault TVL"
            v={tvl === undefined ? '—' : `${fmtAmount(tvl, 18)} ${underlying}`}
          />
        </dl>
      )}

      <Button
        size="sm"
        variant="outline"
        className="label-micro mt-2.5 h-6 w-full px-2"
        onClick={onDeposit}
      >
        Deposit
      </Button>
    </div>
  );
}

export function LeverageVaults() {
  const { sodax } = useSodaxContext();
  const vaults = useMemo(
    () => sodax.leverageYield.listVaults(),
    [sodax],
  );

  const [depositing, setDepositing] = useState<LeverageYieldVault | null>(null);

  if (!vaults.length) return null;

  return (
    <>
      <InstrumentHeader title="Leverage Vaults" as="h2">
        <Badge variant="outline" className="label-micro">
          {vaults.length} on Sonic
        </Badge>
      </InstrumentHeader>
      <div className="flex flex-col gap-2 p-3.5">
        {vaults.map(v => (
          <VaultCard key={v.vault} vault={v} onDeposit={() => setDepositing(v)} />
        ))}
        <Note>
          Leverage vaults hold borrowed debt and can be liquidated. The effective rate
          falls — and can go negative — if the borrow rate rises above the supply rate.
          The staking yield is an external estimate, not a protocol guarantee.
        </Note>
      </div>

      {depositing && (
        <LeverageDepositSheet
          vault={depositing}
          onClose={() => setDepositing(null)}
        />
      )}
    </>
  );
}
