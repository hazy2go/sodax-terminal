'use client';

import { useQuery } from '@tanstack/react-query';
import { useXService } from '@sodax/wallet-sdk-react';
import type { ChainType, XToken } from '@sodax/types';
import type { ChainFamily, RegistryToken } from './types';

/** Wallet balances through the kit's per-family XService readers (RPC reads, no signing). */
export function useTokenBalances(family: ChainFamily | null | undefined, address: string | undefined, tokens: RegistryToken[]) {
  const service = useXService({ xChainType: (family ?? undefined) as ChainType | undefined });
  return useQuery({
    queryKey: ['balances', family, address, tokens.map(t => `${t.chainKey}:${t.address}`).join(',')],
    enabled: Boolean(service && address && tokens.length),
    refetchInterval: 30_000,
    retry: 1,
    queryFn: async () => {
      const out: Record<string, bigint> = {};
      // XService readers key by token address and read one chain per call.
      const byChain = new Map<string, RegistryToken[]>();
      for (const t of tokens) byChain.set(t.chainKey, [...(byChain.get(t.chainKey) ?? []), t]);
      await Promise.all(
        [...byChain.entries()].map(async ([chainKey, list]) => {
          try {
            const res = await service!.getBalances(address, list as unknown as XToken[]);
            for (const t of list) {
              const v = res[t.address];
              if (v !== undefined) out[`${chainKey}:${t.address}`] = v;
            }
          } catch {
            /* one slow RPC should not blank the others */
          }
        }),
      );
      return out;
    },
  });
}
