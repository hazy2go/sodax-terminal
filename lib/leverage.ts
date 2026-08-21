/**
 * Leverage-yield units and matching.
 *
 * The SDK reports leverage rates in three different scales in a single object —
 * RAY (1e27) for rates, WAD (1e18) for the multiplier, basis points for LTV — so
 * every read goes through a named converter here rather than an inline divide.
 */
import { normalize, RAY_DECIMALS, type LeverageYieldVault } from '@sodax/sdk';
import type { ReserveUsdFormat } from '@sodax/dapp-kit';
import { cleanSymbol } from '@/lib/format';

/**
 * RAY (1e27) rate → a fraction, i.e. 0.0842 for 8.42%. Routinely negative: a
 * leverage loop whose borrow rate exceeds its supply rate loses money.
 * `normalize` wants a BigNumberValue, so the bigint goes in as a string.
 */
export function rayToFraction(ray: bigint): number {
  return Number(normalize(ray.toString(), RAY_DECIMALS));
}

/** WAD (1e18) leverage multiplier → "4.56x". */
export function fmtMultiplier(wad: bigint): string {
  return `${(Number(wad) / 1e18).toFixed(2)}x`;
}

/** Basis points out of 10,000 → "82%". */
export function fmtBps(bps: bigint): string {
  return `${(Number(bps) / 100).toFixed(0)}%`;
}

/**
 * WAD health factor, where `type(uint256).max` means "no debt" rather than an
 * astronomically safe position. Compare against thresholds only via this — the
 * money market's `-1` sentinel already shipped as a red "HF -1.00" badge once.
 */
export function readHealthFactor(wad: bigint): { noDebt: true } | { noDebt: false; value: number } {
  if (wad > 2n ** 200n) return { noDebt: true };
  return { noDebt: false, value: Number(wad) / 1e18 };
}

/**
 * Vault → money-market reserve. `vault.asset` is the hub-side wrapper (sodaWEETH),
 * which is exactly a reserve's `underlyingAsset`; the symbol match is a fallback for
 * a vault whose asset address drifts out of the reserve set.
 */
export function matchReserve(
  vault: LeverageYieldVault,
  reserves: readonly ReserveUsdFormat[],
): ReserveUsdFormat | undefined {
  const byAddress = reserves.find(
    r => r.underlyingAsset?.toLowerCase() === vault.asset.toLowerCase(),
  );
  if (byAddress) return byAddress;
  const want = vaultAssetSymbol(vault).toLowerCase();
  return reserves.find(r => cleanSymbol(r.symbol).toLowerCase() === want);
}

/** `lsodaWEETH` → `weETH`. The share symbol carries the underlying's name. */
export function vaultAssetSymbol(vault: LeverageYieldVault): string {
  return vault.name.startsWith('lsoda') ? vault.name.slice(5) : vault.name;
}
