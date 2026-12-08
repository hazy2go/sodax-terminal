import { NextResponse } from 'next/server';
import { buildRegistry } from '@/lib/server/registry';

/** Every network and every swap token, straight from the SODAX API. */
export const revalidate = 600;

export async function GET() {
  const reg = await buildRegistry();
  if (!reg) return NextResponse.json({ error: 'SODAX API unavailable' }, { status: 502 });
  return NextResponse.json(reg, {
    headers: { 'Cache-Control': 'public, s-maxage=600, stale-while-revalidate=3600' },
  });
}
