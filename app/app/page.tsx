import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Terminal } from '@/components/app/Terminal';

export const metadata: Metadata = {
  title: 'Terminal',
  description: 'Trade every SODAX network and every tokenized stock: market and limit orders, lending, leverage vaults and staking.',
};

export default function TerminalPage() {
  return (
    <Suspense>
      <Terminal />
    </Suspense>
  );
}
