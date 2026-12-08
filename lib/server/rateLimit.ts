import 'server-only';

/**
 * Per-instance token bucket. Vercel functions are stateless, so this is a
 * speed bump per warm instance rather than a global quota; the upstream API
 * keeps its own limits and answers 429 past them.
 */
type Bucket = { tokens: number; at: number };
const buckets = new Map<string, Bucket>();

export function rateLimit(key: string, perMinute: number): boolean {
  const now = Date.now() / 1000;
  for (const [k, b] of buckets) if (now - b.at > 120) buckets.delete(k);
  const b = buckets.get(key) ?? { tokens: perMinute, at: now };
  const tokens = Math.min(perMinute, b.tokens + (now - b.at) * (perMinute / 60));
  if (tokens < 1) {
    buckets.set(key, { tokens, at: now });
    return false;
  }
  buckets.set(key, { tokens: tokens - 1, at: now });
  return true;
}

export function clientIp(req: Request): string {
  const xff = req.headers.get('x-forwarded-for');
  if (xff) return xff.split(',')[0].trim();
  return req.headers.get('x-real-ip') ?? 'local';
}
