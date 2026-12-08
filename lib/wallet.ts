'use client';

import { useWalletProvider, useXAccount } from '@sodax/wallet-sdk-react';
import type { ChainType } from '@sodax/types';
import type { ChainFamily } from './types';

/** Every family the 2.4.0 kit mounts, in the order the connect sheet lists them. */
export const FAMILIES: { type: ChainFamily; label: string; hint: string }[] = [
  { type: 'EVM', label: 'EVM', hint: 'Sonic, Ethereum, Base, Arbitrum, BNB, Robinhood, Hedera and every other EVM network' },
  { type: 'SOLANA', label: 'Solana', hint: 'Phantom, Solflare, Backpack' },
  { type: 'SUI', label: 'Sui', hint: 'Sui Wallet, Slush, Suiet' },
  { type: 'STELLAR', label: 'Stellar', hint: 'Freighter, xBull, Lobstr' },
  { type: 'XRP', label: 'XRP Ledger', hint: 'GemWallet, Xaman' },
  { type: 'BITCOIN', label: 'Bitcoin', hint: 'Xverse, Unisat, OKX' },
  { type: 'NEAR', label: 'NEAR', hint: 'HOT, Meteor, MyNearWallet' },
  { type: 'INJECTIVE', label: 'Injective', hint: 'Keplr, Leap, MetaMask' },
  { type: 'ICON', label: 'ICON', hint: 'Hana' },
  { type: 'STACKS', label: 'Stacks', hint: 'Leather, Xverse' },
  { type: 'TRON', label: 'Tron', hint: 'TronLink' },
  { type: 'TON', label: 'TON', hint: 'Tonkeeper, MyTonWallet' },
  { type: 'ZCASH', label: 'Zcash', hint: 'Zcash-capable wallets' },
  { type: 'CARDANO', label: 'Cardano', hint: 'Eternl, Lace, Nami' },
];

export function familyLabel(t: ChainFamily): string {
  return FAMILIES.find(f => f.type === t)?.label ?? t;
}

/** Account and signer for one chain family. */
export function useFamilyWallet(family: ChainFamily | null | undefined) {
  const xChainType = (family ?? 'EVM') as ChainType;
  const account = useXAccount({ xChainType });
  const provider = useWalletProvider({ xChainType });
  return {
    address: family ? account.address : undefined,
    provider: family ? (provider as unknown) : undefined,
  };
}
