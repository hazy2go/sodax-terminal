import 'server-only';
import { sodaxFetch } from './sodax';
import type { Registry, RegistryChain, RegistryToken } from '@/lib/types';

/**
 * Every network and every swap token, straight from the SODAX API. Nothing
 * here is hard-coded: a chain or a stock added upstream shows up on the next
 * revalidation.
 */

const NAME_FIX: Record<string, string> = {
  hyper: 'HyperEVM',
  sui: 'Sui',
  hedera: 'Hedera',
  near: 'NEAR',
  lightlink: 'LightLink',
  'robinhood': 'Robinhood Chain',
};

type ChainCfg = { chain?: { name?: string; type?: string; chainId?: number | string } };

export async function buildRegistry(): Promise<Registry | null> {
  const [tokensRes, cfgRes, relayRes, hubRes] = await Promise.all([
    sodaxFetch('/swaps/tokens', { method: 'GET', revalidate: 600 }),
    sodaxFetch('/be/config/spoke/all-chains-configs', { method: 'GET', revalidate: 600 }),
    sodaxFetch('/be/config/relay/chain-id-map', { method: 'GET', revalidate: 600 }),
    sodaxFetch('/be/config/hub/assets', { method: 'GET', revalidate: 600 }),
  ]);
  if (tokensRes.status !== 200 || cfgRes.status !== 200 || relayRes.status !== 200) {
    return null;
  }

  const rawTokens = (
    tokensRes.body && typeof tokensRes.body === 'object' && 'data' in (tokensRes.body as object)
      ? (tokensRes.body as { data: unknown }).data
      : tokensRes.body
  ) as Record<string, RegistryToken[]>;
  const cfg = cfgRes.body as Record<string, ChainCfg>;
  const relay = relayRes.body as Record<string, string>;

  const keys = Array.from(new Set([...Object.keys(relay), ...Object.keys(rawTokens)]));
  const chains: RegistryChain[] = keys.map(key => {
    const c = cfg[key]?.chain;
    const chainId = c?.chainId;
    return {
      key,
      name: NAME_FIX[key] ?? c?.name ?? key,
      type: (c?.type ?? 'EVM') as RegistryChain['type'],
      evmChainId: c?.type === 'EVM' && Number.isFinite(Number(chainId)) ? Number(chainId) : null,
      relayId: relay[key] ?? null,
      tokenCount: rawTokens[key]?.length ?? 0,
    };
  });

  const tokens: RegistryToken[] = [];
  for (const [chainKey, list] of Object.entries(rawTokens)) {
    for (const t of list) {
      tokens.push({
        symbol: t.symbol,
        name: t.name,
        decimals: t.decimals,
        address: t.address,
        chainKey,
        hubAsset: t.hubAsset,
        vault: t.vault,
        isRwa: t.isRwa === true,
      });
    }
  }

  // Hub-side addresses (assets and vaults) to symbol and decimals: intents and the order book speak in these.
  const hub: Registry['hub'] = {};
  if (hubRes.status === 200) {
    for (const byToken of Object.values(hubRes.body as Record<string, Record<string, { asset: string; decimal: number; vault: string; symbol: string }>>)) {
      for (const a of Object.values(byToken)) {
        const asset = a.asset.toLowerCase();
        if (!hub[asset]) hub[asset] = { symbol: a.symbol, decimals: a.decimal };
        const vault = a.vault.toLowerCase();
        if (!hub[vault]) hub[vault] = { symbol: a.symbol, decimals: vault === asset ? a.decimal : 18 };
      }
    }
  }
  return { chains, tokens, hub, fetchedAt: Date.now() };
}
