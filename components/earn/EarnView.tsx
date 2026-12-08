'use client';

import { useState } from 'react';
import { Section } from '@/components/common/States';
import { ReservesTable } from './ReservesTable';
import { MMDialog } from './MMDialog';
import { Vaults } from './Vaults';
import { Staking } from './Staking';
import type { RegistryIndex, Reserve } from '@/lib/data';

export function EarnView({ registry }: { registry: RegistryIndex }) {
  const [reserve, setReserve] = useState<Reserve | null>(null);
  return (
    <div className="divide-y divide-hair">
      <Vaults registry={registry} />
      <Section title="Money market" aside={<span>Supply from any network, borrow to any network</span>}>
        <ReservesTable onPick={setReserve} />
      </Section>
      <Staking registry={registry} />
      {reserve && <MMDialog reserve={reserve} registry={registry} onClose={() => setReserve(null)} />}
    </div>
  );
}
