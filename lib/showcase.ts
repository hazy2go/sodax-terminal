'use client';

import { createContext, useContext } from 'react';
import type { Phase, TrackedOrder } from './intents';

/**
 * ?showcase=1: a recording mode. The ticket runs its full phase sequence on a
 * timer instead of asking a wallet, and Portfolio shows sample positions.
 * Nothing is signed, nothing is sent, and the top bar says so.
 */
export const ShowcaseContext = createContext(false);
export const useShowcase = () => useContext(ShowcaseContext);

export const SHOWCASE_ADDRESS = '0x5ODAX000000000000000000000000000000Te12';

export async function simulatePhases(
  kind: 'swap' | 'limit' | 'vault' | 'vaultWithdraw',
  onPhase: (p: Phase) => void,
): Promise<void> {
  const seq: [Phase, number][] = [
    ['checking', 500],
    ['approving', 900],
    ['building', 600],
    ['signing', 1100],
    ['submitting', 700],
    ['relaying', 1600],
    kind === 'limit' ? ['open', 0] : ['filling', 1400],
  ];
  if (kind !== 'limit') seq.push(['settled', 0]);
  for (const [p, ms] of seq) {
    onPhase(p);
    if (ms) await new Promise(r => setTimeout(r, ms));
  }
}

const now = Date.now();
const intent = (input: string, output: string, a: string, m: string) => ({
  intentId: '0',
  creator: SHOWCASE_ADDRESS,
  inputToken: input,
  outputToken: output,
  inputAmount: a,
  minOutputAmount: m,
  deadline: '0',
  allowPartialFill: false,
  srcChain: '146',
  dstChain: '1',
  srcAddress: SHOWCASE_ADDRESS,
  dstAddress: SHOWCASE_ADDRESS,
  solver: '0x0000000000000000000000000000000000000000',
  data: '0x',
});

export const SHOWCASE_ORDERS: TrackedOrder[] = [
  {
    id: '0xshowcase01',
    kind: 'limit',
    srcChainKey: 'sonic',
    walletAddress: SHOWCASE_ADDRESS,
    pair: 'USDC → NVDAx',
    amountIn: '2,500.00 USDC',
    minOut: '14.2 NVDAx',
    createdAt: now - 1000 * 60 * 42,
    phase: 'open',
    intent: intent('usdc', 'nvdax', '2500000000', '1420000000'),
    relayData: '0x',
  },
  {
    id: '0xshowcase02',
    kind: 'swap',
    srcChainKey: '0x2105.base',
    walletAddress: SHOWCASE_ADDRESS,
    pair: 'ETH → TSLAx',
    amountIn: '0.75 ETH',
    minOut: '2.86 TSLAx',
    createdAt: now - 1000 * 60 * 60 * 5,
    phase: 'settled',
    intent: intent('eth', 'tslax', '750000000000000000', '286000000'),
    relayData: '0x',
  },
  {
    id: '0xshowcase03',
    kind: 'limit',
    srcChainKey: 'sonic',
    walletAddress: SHOWCASE_ADDRESS,
    pair: 'USDC → SPYx',
    amountIn: '1,000.00 USDC',
    minOut: '1.52 SPYx',
    createdAt: now - 1000 * 60 * 60 * 26,
    phase: 'cancelled',
    intent: intent('usdc', 'spyx', '1000000000', '152000000'),
    relayData: '0x',
  },
];

export const SHOWCASE_HOLDINGS = [
  { symbol: 'USDC', chainKey: 'sonic', amount: 8420.55, price: 1 },
  { symbol: 'NVDAx', chainKey: 'solana', amount: 12.4, price: 176.2 },
  { symbol: 'TSLAx', chainKey: 'solana', amount: 2.86, price: 366.1 },
  { symbol: 'ETH', chainKey: '0x2105.base', amount: 1.92, price: 1411.6 },
  { symbol: 'AAPL', chainKey: 'robinhood', amount: 9, price: 229.4 },
  { symbol: 'SODA', chainKey: 'sonic', amount: 15200, price: 0.031 },
];

export const SHOWCASE_MM = { supplied: 12650, borrowed: 3100 };
