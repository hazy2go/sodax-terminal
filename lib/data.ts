'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from './api';
import type {
  Candle,
  EffectiveApr,
  LeverageVault,
  MMAsset,
  OraclePrice,
  OrderbookEntry,
  Registry,
  RegistryChain,
  RegistryToken,
} from './types';
import { cleanSymbol } from './format';

/* ------------------------------------------------------------------ registry */

export type RegistryIndex = Registry & {
  chainByKey: Map<string, RegistryChain>;
  chainByRelay: Map<string, RegistryChain>;
  tokensByChain: Map<string, RegistryToken[]>;
  /** Hub-side address (asset or vault, lowercase) to a representative token. */
  byHub: Map<string, { symbol: string; decimals: number }>;
};

export function useRegistry() {
  return useQuery({
    queryKey: ['registry'],
    staleTime: 10 * 60_000,
    queryFn: async (): Promise<RegistryIndex> => {
      const res = await fetch('/api/registry');
      if (!res.ok) throw new Error('Could not load networks and tokens from the SODAX API.');
      const reg = (await res.json()) as Registry;
      const chainByKey = new Map(reg.chains.map(c => [c.key, c]));
      const chainByRelay = new Map(reg.chains.filter(c => c.relayId).map(c => [String(c.relayId), c]));
      const tokensByChain = new Map<string, RegistryToken[]>();
      const byHub = new Map<string, { symbol: string; decimals: number }>(Object.entries(reg.hub ?? {}));
      for (const t of reg.tokens) {
        const list = tokensByChain.get(t.chainKey) ?? [];
        list.push(t);
        tokensByChain.set(t.chainKey, list);
        if (t.hubAsset && !byHub.has(t.hubAsset.toLowerCase()))
          byHub.set(t.hubAsset.toLowerCase(), { symbol: t.symbol, decimals: t.decimals });
      }
      for (const t of reg.tokens) {
        if (t.vault && !byHub.has(t.vault.toLowerCase()))
          byHub.set(t.vault.toLowerCase(), { symbol: cleanSymbol(t.symbol), decimals: 18 });
      }
      return { ...reg, chainByKey, chainByRelay, tokensByChain, byHub };
    },
  });
}

export function chainName(reg: RegistryIndex | undefined, key: string): string {
  return reg?.chainByKey.get(key)?.name ?? key;
}

/* -------------------------------------------------------------------- stocks */

/** TSLAx (Solana xStock) and TSLA (Robinhood token) are the same underlying. */
export function stockTicker(t: RegistryToken): string {
  if (t.chainKey === 'solana' && /x$/.test(t.symbol) && t.symbol.length > 2) return t.symbol.slice(0, -1).toUpperCase();
  return t.symbol.toUpperCase();
}

export type StockGroup = {
  ticker: string;
  name: string;
  tokens: RegistryToken[];
};

/** Every RWA token the API serves (isRwa), grouped by underlying, across every chain. */
export function groupStocks(reg: RegistryIndex | undefined): StockGroup[] {
  if (!reg) return [];
  const groups = new Map<string, StockGroup>();
  for (const t of reg.tokens) {
    if (!t.isRwa) continue;
    const ticker = stockTicker(t);
    const g = groups.get(ticker) ?? { ticker, name: '', tokens: [] };
    g.tokens.push(t);
    // Prefer the plain issuer name over "… • Robinhood Token" / "… xStock".
    const clean = t.name.replace(/\s*•.*$/, '').replace(/\s*xStock$/, '').trim();
    if (!g.name || clean.length < g.name.length) g.name = clean;
    groups.set(ticker, g);
  }
  return [...groups.values()].sort((a, b) => b.tokens.length - a.tokens.length || a.ticker.localeCompare(b.ticker));
}

/* -------------------------------------------------------------------- oracle */

export type PriceBook = {
  byAddress: Map<string, number>;
  bySymbol: Map<string, number>;
  updatedAt: number;
};

export function useOracle() {
  return useQuery({
    queryKey: ['oracle-latest'],
    refetchInterval: 15_000,
    queryFn: async (): Promise<PriceBook> => {
      const rows = await api<OraclePrice[]>('be/oracle/latest');
      const byAddress = new Map<string, number>();
      const bySymbol = new Map<string, number>();
      let updatedAt = 0;
      for (const r of rows) {
        if (!Number.isFinite(r.priceUsd)) continue;
        byAddress.set(r.address.toLowerCase(), r.priceUsd);
        const sym = cleanSymbol(r.symbol.replace(/^[A-Z]+_|_ASSET$/g, '')).toUpperCase();
        if (!bySymbol.has(sym)) bySymbol.set(sym, r.priceUsd);
        updatedAt = Math.max(updatedAt, r.updatedAt);
      }
      return { byAddress, bySymbol, updatedAt };
    },
  });
}

export function tokenPrice(book: PriceBook | undefined, t: Pick<RegistryToken, 'hubAsset' | 'vault' | 'symbol'> | null | undefined): number | null {
  if (!book || !t) return null;
  const a = t.hubAsset ? book.byAddress.get(t.hubAsset.toLowerCase()) : undefined;
  if (a !== undefined) return a;
  const v = t.vault ? book.byAddress.get(t.vault.toLowerCase()) : undefined;
  if (v !== undefined) return v;
  return book.bySymbol.get(cleanSymbol(t.symbol).toUpperCase()) ?? null;
}

export function useCandles(symbol: string | null, interval: '5m' | '1h' | '1d') {
  return useQuery({
    queryKey: ['candles', symbol, interval],
    enabled: Boolean(symbol),
    refetchInterval: interval === '5m' ? 30_000 : 120_000,
    retry: 1,
    queryFn: async () => {
      const span = interval === '5m' ? 60 * 60 * 12 : interval === '1h' ? 60 * 60 * 24 * 10 : 60 * 60 * 24 * 180;
      const to = Math.floor(Date.now() / 1000);
      const res = await api<{ candles: Candle[] }>('be/oracle/candles', {
        search: { symbol: symbol!, interval, from: to - span, to },
      });
      return res.candles ?? [];
    },
  });
}

export function useOracleSymbols() {
  return useQuery({
    queryKey: ['oracle-markets'],
    staleTime: 10 * 60_000,
    queryFn: async () => new Set((await api<{ symbols: string[] }>('be/oracle/markets')).symbols),
  });
}

/* ------------------------------------------------------------- money market */

const SECONDS_PER_YEAR = 31_536_000;
const RAY = 1e27;

export function aprToApy(rayRate: string): number {
  const apr = Number(rayRate) / RAY;
  if (!Number.isFinite(apr) || apr <= 0) return 0;
  return Math.pow(1 + apr / SECONDS_PER_YEAR, SECONDS_PER_YEAR) - 1;
}

export type Reserve = MMAsset & {
  display: string;
  price: number | null;
  supplied: number;
  borrowed: number;
  suppliedUsd: number | null;
  borrowedUsd: number | null;
  supplyApy: number;
  borrowApy: number;
  utilization: number;
};

export function useReserves() {
  const { data: assets, ...rest } = useQuery({
    queryKey: ['mm-assets'],
    refetchInterval: 30_000,
    queryFn: () => api<MMAsset[]>('be/moneymarket/asset/all'),
  });
  const { data: book } = useOracle();
  const data = useMemo<Reserve[] | undefined>(() => {
    if (!assets) return undefined;
    return assets
      .filter(a => a.isActive)
      .map(a => {
        // Reserve balances are vault shares, always 18 decimals.
        const supplied = Number(a.totalATokenBalance) / 1e18;
        const borrowed = Number(a.totalVariableDebtTokenBalance) / 1e18;
        // By reserve address only: symbol fallbacks mis-price reserves like LL.
        const price = book?.byAddress.get(a.reserveAddress.toLowerCase()) ?? null;
        return {
          ...a,
          display: cleanSymbol(a.symbol),
          price,
          supplied,
          borrowed,
          suppliedUsd: price === null ? null : supplied * price,
          borrowedUsd: price === null ? null : borrowed * price,
          supplyApy: aprToApy(a.liquidityRate),
          borrowApy: aprToApy(a.variableBorrowRate),
          utilization: supplied > 0 ? Math.min(1, borrowed / supplied) : 0,
        };
      });
  }, [assets, book]);
  return { data, ...rest };
}

/* ----------------------------------------------------------------- orderbook */

export const ORDERBOOK_LIMIT = 500;

export function useOrderbook() {
  return useQuery({
    queryKey: ['orderbook'],
    refetchInterval: 12_000,
    queryFn: () => api<{ total: number; data: OrderbookEntry[] }>('be/solver/orderbook', { search: { limit: ORDERBOOK_LIMIT } }),
  });
}

export function useFilledCount() {
  return useQuery({
    queryKey: ['filled-count'],
    refetchInterval: 60_000,
    queryFn: async () => (await api<{ filledCount: number }>('be/solver/volume/stats')).filledCount,
  });
}

/* -------------------------------------------------------------- leverage yield */

export function useVaults() {
  return useQuery({
    queryKey: ['lev-vaults'],
    staleTime: 10 * 60_000,
    queryFn: () => api<LeverageVault[]>('leverage-yield/vaults'),
  });
}

export function useVaultApr(vault: string) {
  return useQuery({
    queryKey: ['lev-apr', vault],
    refetchInterval: 120_000,
    queryFn: () => api<EffectiveApr>('leverage-yield/apr/effective', { search: { vault } }),
  });
}

export function useVaultTvl(vault: string) {
  return useQuery({
    queryKey: ['lev-tvl', vault],
    refetchInterval: 120_000,
    queryFn: async () => (await api<{ totalAssets: string }>('leverage-yield/total-assets', { search: { vault } })).totalAssets,
  });
}

export const rayToFraction = (ray: string) => Number(ray) / RAY;
export const wadToNumber = (wad: string) => Number(wad) / 1e18;

/* ------------------------------------------------ money-market spoke tokens */

export type MMToken = { symbol: string; name: string; decimals: number; address: string; xChainId: string };

export function useMMTokens() {
  return useQuery({
    queryKey: ['mm-tokens'],
    staleTime: 10 * 60_000,
    queryFn: () => api<Record<string, MMToken[]>>('be/config/money-market/tokens'),
  });
}

/** Spoke tokens that can supply into or borrow out of a reserve: registry tokens whose hub vault is the reserve. */
export function reserveListings(reg: RegistryIndex | undefined, mm: Record<string, MMToken[]> | undefined, reserveAddress: string): RegistryToken[] {
  if (!reg || !mm) return [];
  const r = reserveAddress.toLowerCase();
  return reg.tokens.filter(
    t => t.vault?.toLowerCase() === r && (mm[t.chainKey] ?? []).some(m => m.address.toLowerCase() === t.address.toLowerCase()),
  );
}

export const INTENT_HUB_DECIMALS = 18;

/** Hub-side amount (intent input/output) to a number, via the registry's hub map. */
export function hubAmount(reg: RegistryIndex | undefined, token: string, raw: string): { value: number; symbol: string } {
  const info = reg?.byHub.get(token.toLowerCase());
  const decimals = info?.decimals ?? INTENT_HUB_DECIMALS;
  let value = NaN;
  try {
    value = Number(BigInt(raw)) / 10 ** decimals;
  } catch {
    /* malformed */
  }
  return { value, symbol: info ? cleanSymbol(info.symbol) : `${token.slice(0, 6)}…` };
}
