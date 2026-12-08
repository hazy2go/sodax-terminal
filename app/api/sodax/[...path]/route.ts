import { NextResponse } from 'next/server';
import { sodaxFetch, PARTNER_FEE } from '@/lib/server/sodax';
import { rateLimit, clientIp } from '@/lib/server/rateLimit';

/**
 * Same-origin, allowlisted proxy to the SODAX API.
 *
 *   /api/sodax/swaps/*           -> https://api.sodax.com/v1/swaps/*
 *   /api/sodax/be/*              -> https://api.sodax.com/v1/be/*        (reads only)
 *   /api/sodax/leverage-yield/*  -> https://api.sodax.com/v1/leverage-yield/*
 *
 * The key is added here. Only the endpoints the terminal uses are forwarded,
 * so the proxy cannot be used as a free keyed SODAX gateway.
 */

const HEX40 = '0x[0-9a-fA-F]{40}';
const HEX64 = '0x[0-9a-fA-F]{64}';

const GET_RULES: RegExp[] = [
  /^swaps\/tokens(\/[A-Za-z0-9.\-]{1,40})?$/,
  /^swaps\/deadline$/,
  /^swaps\/submit-tx\/status$/,
  /^be\/config\/(hub\/assets|relay\/chain-id-map|spoke\/chains|money-market\/tokens)$/,
  /^be\/moneymarket\/asset\/all$/,
  new RegExp(`^be/moneymarket/position/${HEX40}$`),
  /^be\/solver\/(orderbook|volume\/stats)$/,
  new RegExp(`^be/intent/user/${HEX40}$`),
  new RegExp(`^be/intent/(tx/)?${HEX64}$`),
  /^be\/oracle\/(candles|latest|latest\/meta|markets)$/,
  /^leverage-yield\/(vaults|apr\/effective|total-assets|share-balance|max-withdraw|preview\/(withdraw|redeem)|position|deadline|submit-tx\/status)$/,
];

const POST_RULES = new Set([
  'swaps/quote',
  'swaps/allowance/check',
  'swaps/approve',
  'swaps/intents',
  'swaps/limit-orders',
  'swaps/submit-tx',
  'swaps/intents/cancel',
  'swaps/intents/status',
  'leverage-yield/quote/deposit',
  'leverage-yield/allowance/check',
  'leverage-yield/approve',
  'leverage-yield/intents/deposit',
  'leverage-yield/quote/withdraw',
  'leverage-yield/intents/withdraw',
  'leverage-yield/submit-tx',
  'leverage-yield/intents/cancel',
]);

/** Bodies that price or build a trade carry the partner fee, so the quote and the intent agree. Vault withdraws take none. */
const FEE_BEARING = new Set([
  'swaps/quote',
  'swaps/allowance/check',
  'swaps/approve',
  'swaps/intents',
  'swaps/limit-orders',
  'leverage-yield/quote/deposit',
  'leverage-yield/allowance/check',
  'leverage-yield/approve',
  'leverage-yield/intents/deposit',
]);

/** Reads that are the same for everyone get a short CDN cache. */
const CACHE_S: [RegExp, number][] = [
  [/^swaps\/tokens/, 300],
  [/^be\/config\//, 300],
  [/^be\/moneymarket\/asset\/all$/, 30],
  [/^be\/oracle\/(latest|markets)/, 5],
  [/^be\/oracle\/candles$/, 30],
  [/^be\/solver\//, 5],
  [/^leverage-yield\/(vaults|apr|total-assets|position)/, 60],
];

async function forward(req: Request, segments: string[], method: 'GET' | 'POST') {
  const path = segments.join('/');
  const allowed = method === 'GET' ? GET_RULES.some(r => r.test(path)) : POST_RULES.has(path);
  if (!allowed) return NextResponse.json({ error: 'not found' }, { status: 404 });

  // Reads poll; writes are a handful per trade.
  const limit = method === 'GET' ? 400 : 90;
  if (!rateLimit(`${method}:${clientIp(req)}`, limit)) {
    return NextResponse.json({ error: 'too many requests' }, { status: 429, headers: { 'Retry-After': '5' } });
  }

  let body: unknown;
  if (method === 'POST') {
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'invalid json' }, { status: 400 });
    }
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      return NextResponse.json({ error: 'body must be an object' }, { status: 400 });
    }
    const b = body as Record<string, unknown>;
    // The browser never chooses the fee or a hook.
    delete b.partnerFee;
    delete b.hook;
    if (FEE_BEARING.has(path) && PARTNER_FEE) b.partnerFee = PARTNER_FEE;
  }

  const url = new URL(req.url);
  try {
    const { status, body: out } = await sodaxFetch(`/${path}`, {
      method,
      body,
      search: url.search,
      timeoutMs: /intents\/(deposit|withdraw)$|^swaps\/intents$/.test(path) ? 45_000 : 30_000,
    });
    const ttl = method === 'GET' && status === 200 ? CACHE_S.find(([r]) => r.test(path))?.[1] : undefined;
    return NextResponse.json(out, {
      status,
      headers: ttl
        ? { 'Cache-Control': `public, s-maxage=${ttl}, stale-while-revalidate=${ttl * 4}` }
        : { 'Cache-Control': 'no-store' },
    });
  } catch (e) {
    console.error('[sodax proxy]', path, e);
    return NextResponse.json({ error: 'SODAX API unreachable' }, { status: 502 });
  }
}

type Ctx = { params: Promise<{ path: string[] }> };

export async function GET(req: Request, { params }: Ctx) {
  return forward(req, (await params).path, 'GET');
}

export async function POST(req: Request, { params }: Ctx) {
  return forward(req, (await params).path, 'POST');
}
