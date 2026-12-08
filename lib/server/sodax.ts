/**
 * The SODAX HTTP API, server side. The key rides in `x-api-key` from here and
 * never reaches the browser: the browser talks to /api/sodax/*, which forwards.
 */
import 'server-only';

const ROOT = process.env.SODAX_API_ROOT ?? 'https://api.sodax.com/v1';

export type Upstream = { status: number; body: unknown };

export async function sodaxFetch(
  path: string,
  init: { method: 'GET' | 'POST'; body?: unknown; search?: string; revalidate?: number; timeoutMs?: number },
): Promise<Upstream> {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  const key = process.env.SODAX_API_KEY;
  if (key) headers['x-api-key'] = key;

  const res = await fetch(`${ROOT}${path}${init.search ?? ''}`, {
    method: init.method,
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    ...(init.revalidate ? { next: { revalidate: init.revalidate } } : { cache: 'no-store' as const }),
    signal: AbortSignal.timeout(init.timeoutMs ?? 30_000),
  });
  const text = await res.text();
  let body: unknown = text;
  try {
    body = JSON.parse(text);
  } catch {
    /* plain text */
  }
  return { status: res.status, body };
}

/** Partner fee, injected server-side so a quote and the intent it prices always agree. */
const PARTNER = process.env.PARTNER_FEE_ADDRESS ?? process.env.NEXT_PUBLIC_PARTNER_SONIC_ADDRESS ?? '';
export const PARTNER_FEE = /^0x[0-9a-fA-F]{40}$/.test(PARTNER)
  ? { address: PARTNER, percentage: 15 }
  : undefined;
