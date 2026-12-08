/** Every figure in the terminal goes through these. Minus signs are real minus signs. */

const MINUS = '−';

export function fmtUsd(v: number | null | undefined, opts?: { compact?: boolean; sign?: boolean }): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const abs = Math.abs(v);
  const sign = v < 0 ? MINUS : opts?.sign && v > 0 ? '+' : '';
  let body: string;
  if (opts?.compact && abs >= 1e9) body = `${(abs / 1e9).toFixed(2)}B`;
  else if (opts?.compact && abs >= 1e6) body = `${(abs / 1e6).toFixed(2)}M`;
  else if (opts?.compact && abs >= 1e4) body = `${(abs / 1e3).toFixed(1)}K`;
  else
    body = abs.toLocaleString('en-US', {
      minimumFractionDigits: abs >= 1 ? 2 : 2,
      maximumFractionDigits: abs >= 1 ? 2 : abs >= 0.01 ? 4 : 6,
    });
  return `${sign}$${body}`;
}

export function fmtPct(v: number | null | undefined, digits = 2, opts?: { sign?: boolean }): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const sign = v < 0 ? MINUS : opts?.sign && v > 0 ? '+' : '';
  return `${sign}${Math.abs(v * 100).toFixed(digits)}%`;
}

export function fmtNum(v: number | null | undefined, maxFrac = 4): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const abs = Math.abs(v);
  const sign = v < 0 ? MINUS : '';
  if (abs >= 1e9) return `${sign}${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1e5) return `${sign}${(abs / 1e3).toFixed(1)}K`;
  const frac = abs >= 1000 ? 2 : abs >= 1 ? maxFrac : Math.max(maxFrac, 6);
  return sign + abs.toLocaleString('en-US', { maximumFractionDigits: frac });
}

export function fmtInt(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return v.toLocaleString('en-US');
}

export function fmtPrice(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const d = v >= 1000 ? 2 : v >= 1 ? 2 : v >= 0.01 ? 4 : 8;
  return `$${v.toLocaleString('en-US', { minimumFractionDigits: Math.min(d, 2), maximumFractionDigits: d })}`;
}

export function shortAddr(addr: string | undefined | null, head = 6, tail = 4): string {
  if (!addr) return '';
  if (addr.length <= head + tail + 1) return addr;
  return `${addr.slice(0, head)}…${addr.slice(-tail)}`;
}

/** "soda"-prefixed hub vault symbols to display symbols (sodaUSDC to USDC). */
export function cleanSymbol(symbol: string): string {
  if (/^soda[A-Za-z0-9]/.test(symbol)) return symbol.slice(4);
  return symbol;
}

/** Decimal string to bigint base units. Rejects anything that is not a plain decimal. */
export function parseUnits(amount: string, decimals: number): bigint | null {
  if (!/^\d*\.?\d*$/.test(amount) || amount === '' || amount === '.') return null;
  const [whole, frac = ''] = amount.split('.');
  if (frac.length > decimals) return null;
  return BigInt(whole || '0') * 10n ** BigInt(decimals) + BigInt((frac + '0'.repeat(decimals)).slice(0, decimals) || '0');
}

export function formatUnits(value: bigint, decimals: number): string {
  const neg = value < 0n;
  const v = neg ? -value : value;
  if (decimals === 0) return (neg ? '-' : '') + v.toString();
  const s = v.toString().padStart(decimals + 1, '0');
  const out = `${s.slice(0, -decimals)}.${s.slice(-decimals)}`.replace(/\.?0+$/, '');
  return (neg ? '-' : '') + out;
}

export function unitsToNumber(value: bigint | string, decimals: number): number {
  try {
    return Number(formatUnits(typeof value === 'string' ? BigInt(value) : value, decimals));
  } catch {
    return NaN;
  }
}

/** Intent deadline: "0" means good-til-cancelled. */
export function fmtDeadline(deadline: string, nowMs: number): string {
  if (deadline === '0') return 'GTC';
  const ms = Number(deadline) * 1000;
  if (!Number.isFinite(ms)) return '—';
  const diff = ms - nowMs;
  if (diff <= 0) return 'Expired';
  const mins = Math.floor(diff / 60_000);
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 48) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

export function fmtAgo(ms: number, now: number): string {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}
