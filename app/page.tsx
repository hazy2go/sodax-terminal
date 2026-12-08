import Link from 'next/link';
import { buildRegistry } from '@/lib/server/registry';
import { sodaxFetch } from '@/lib/server/sodax';
import { Mark, Wordmark } from '@/components/brand/Logo';
import type { MMAsset, OraclePrice, Registry, RegistryToken } from '@/lib/types';

export const revalidate = 300;

/* ------------------------------------------------------------ live figures */

function stockTicker(t: RegistryToken) {
  if (t.chainKey === 'solana' && /x$/.test(t.symbol) && t.symbol.length > 2) return t.symbol.slice(0, -1).toUpperCase();
  return t.symbol.toUpperCase();
}

async function load() {
  const [reg, mm, filled, oracle] = await Promise.all([
    buildRegistry(),
    sodaxFetch('/be/moneymarket/asset/all', { method: 'GET', revalidate: 300 }),
    sodaxFetch('/be/solver/volume/stats', { method: 'GET', revalidate: 300 }),
    sodaxFetch('/be/oracle/latest', { method: 'GET', revalidate: 300 }),
  ]).catch(() => [null, null, null, null] as const);

  const prices = new Map<string, number>();
  if (oracle?.status === 200) for (const p of oracle.body as OraclePrice[]) prices.set(p.address.toLowerCase(), p.priceUsd);

  let supplied: number | null = null;
  if (mm?.status === 200) {
    supplied = 0;
    for (const a of mm.body as MMAsset[]) supplied += (Number(a.totalATokenBalance) / 1e18) * (prices.get(a.reserveAddress.toLowerCase()) ?? 0);
  }
  const filledCount = filled?.status === 200 ? (filled.body as { filledCount: number }).filledCount : null;
  return { reg, supplied, filledCount, prices };
}

function matrix(reg: Registry, prices: Map<string, number>) {
  const rwa = reg.tokens.filter(t => t.isRwa);
  const chainCount = new Map<string, number>();
  for (const t of rwa) chainCount.set(t.chainKey, (chainCount.get(t.chainKey) ?? 0) + 1);
  const cols = [...chainCount.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => reg.chains.find(c => c.key === k)!).filter(Boolean);
  const rows = new Map<string, { ticker: string; name: string; on: Set<string>; price: number | null }>();
  for (const t of rwa) {
    const k = stockTicker(t);
    const r = rows.get(k) ?? { ticker: k, name: t.name.replace(/\s*•.*$/, '').replace(/\s*xStock$/, ''), on: new Set(), price: null };
    r.on.add(t.chainKey);
    const p = t.hubAsset ? prices.get(t.hubAsset.toLowerCase()) : undefined;
    if (r.price === null && p !== undefined) r.price = p;
    rows.set(k, r);
  }
  const all = [...rows.values()].sort((a, b) => b.on.size - a.on.size || a.ticker.localeCompare(b.ticker));
  return { cols, rows: all, listings: rwa.length };
}

const usdCompact = (v: number) =>
  v >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : `$${Math.round(v / 1e3)}K`;

/* -------------------------------------------------------------------- page */

export default async function Landing() {
  const { reg, supplied, filledCount, prices } = await load();
  const m = reg ? matrix(reg, prices) : null;
  const networks = reg?.chains.length ?? 28;
  const tradable = reg?.chains.filter(c => c.tokenCount > 0).length ?? null;
  const tokenCount = reg?.tokens.length ?? null;

  return (
    <div className="min-h-dvh bg-z0 text-z10">
      <header className="mx-auto flex h-14 max-w-[1280px] items-center justify-between px-5 md:px-8">
        <Wordmark />
        <nav className="flex items-center gap-5 text-[13px]">
          <Link href="/app?tab=markets" className="hidden text-z8 hover:text-z10 sm:inline">
            Markets
          </Link>
          <a href="https://docs.sodax.com" className="hidden text-z8 hover:text-z10 sm:inline">
            SODAX docs
          </a>
          <Link href="/app" className="flex h-8 items-center rounded-[2px] bg-z10 px-3 text-[12px] font-semibold text-z0 hover:bg-z9">
            Open terminal
          </Link>
        </nav>
      </header>

      {/* Hero: the claim, set like the cover of an annual report. */}
      <section className="mx-auto max-w-[1280px] px-5 pt-14 pb-16 md:px-8 md:pt-24 md:pb-24">
        <div className="grid gap-12 lg:grid-cols-12">
          <div className="lg:col-span-8">
            <h1 className="h-display text-[clamp(48px,9vw,128px)] text-z10">
              Every chain.
              <br />
              Every stock.
              <br />
              <span className="text-cherry">One terminal.</span>
            </h1>
          </div>
          <div className="flex flex-col justify-end gap-6 lg:col-span-4">
            <p className="max-w-[40ch] text-[16px] leading-relaxed text-z9">
              Swap between {networks} networks, buy tokenized stocks wherever they trade, rest limit orders, lend, borrow and loop
              staked ETH. Every order is an intent, filled by the SODAX solver network, and you sign once on the chain you pay from.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link href="/app" className="flex h-11 items-center rounded-[2px] bg-cherry px-5 text-[14px] font-semibold text-white hover:bg-[oklch(0.6_0.2_355)]">
                Open terminal
              </Link>
              <Link href="/app?tab=markets" className="flex h-11 items-center rounded-[2px] border border-z5 px-5 text-[14px] text-z10 hover:border-z8">
                See the markets
              </Link>
            </div>
          </div>
        </div>

        {/* Live figures on a hairline, each with its own composition bar. */}
        <dl className="mt-16 grid grid-cols-2 border-t border-hair md:mt-24 md:grid-cols-4">
          {[
            { k: 'Networks', v: String(networks), sub: tradable ? `${tradable} with live tokens` : 'Live from the API', share: tradable ? tradable / networks : 1 },
            { k: 'Tokens', v: tokenCount ? tokenCount.toLocaleString('en-US') : '—', sub: 'Swap any to any', share: 1 },
            { k: 'Stock listings', v: m ? String(m.listings) : '—', sub: m ? `${m.rows.length} names on ${m.cols.length} networks` : '', share: m && tokenCount ? m.listings / tokenCount : 0 },
            { k: 'Money market', v: supplied ? usdCompact(supplied) : '—', sub: filledCount ? `${filledCount.toLocaleString('en-US')} intents filled` : 'Supplied', share: 1 },
          ].map((f, i) => (
            <div key={f.k} className={`border-hair py-6 pr-4 ${i % 2 === 1 ? 'pl-4 border-l' : ''} md:pl-4 md:first:pl-0 ${i > 0 ? 'md:border-l' : ''}`}>
              <dt className="label">{f.k}</dt>
              <dd className="fig h-display mt-2 text-[clamp(32px,4.6vw,60px)] text-z10">{f.v}</dd>
              <div className="mt-3 h-[3px] bg-z3" aria-hidden="true">
                <div className="h-full bg-cherry" style={{ width: `${Math.max(2, f.share * 100)}%` }} />
              </div>
              <p className="mt-2 text-[12px] text-z8">{f.sub}</p>
            </div>
          ))}
        </dl>
      </section>

      {/* The stock matrix: names down, networks across. */}
      {m && (
        <section className="border-t border-hair" aria-labelledby="stocks-h">
          <div className="mx-auto max-w-[1280px] px-5 py-16 md:px-8 md:py-24">
            <div className="grid gap-8 lg:grid-cols-12">
              <div className="lg:col-span-4">
                <h2 id="stocks-h" className="h-display text-[clamp(32px,4vw,52px)]">
                  {m.rows.length} stocks,
                  <br />
                  wherever they trade.
                </h2>
                <p className="mt-5 max-w-[38ch] text-[15px] leading-relaxed text-z9">
                  Robinhood tokens on {m.cols.filter(c => c.key !== 'solana' && c.key !== 'ethereum').length} networks, xStocks on Solana, gold on Ethereum. Pay with USDC on Base, receive NVIDIA on
                  Solana. The terminal finds every listing the SODAX API serves and puts each one a click from the ticket.
                </p>
                <Link href="/app" className="mt-6 inline-flex h-10 items-center rounded-[2px] border border-z5 px-4 text-[13px] hover:border-z8">
                  Trade stocks
                </Link>
              </div>
              <div className="overflow-x-auto lg:col-span-8">
                <table className="w-full min-w-[560px] border-collapse text-[12px]">
                  <thead>
                    <tr className="border-b border-hair">
                      <th className="label py-2 pr-3 text-left font-medium">Name</th>
                      <th className="label px-2 py-2 text-right font-medium">Oracle</th>
                      {m.cols.map(c => (
                        <th key={c.key} className="label px-1 py-2 text-center font-medium" title={c.name}>
                          <span className="block w-full truncate">{c.name.replace(' Chain', '').replace('XRP Ledger', 'XRPL')}</span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {m.rows.slice(0, 18).map(r => (
                      <tr key={r.ticker} className="border-b border-z2">
                        <td className="py-1.5 pr-3">
                          <span className="font-semibold text-z10">{r.ticker}</span>
                          <span className="ml-2 hidden text-z8 md:inline">{r.name.slice(0, 28)}</span>
                        </td>
                        <td className="num px-2 py-1.5 text-right text-z9">{r.price !== null ? `$${r.price.toFixed(2)}` : '—'}</td>
                        {m.cols.map(c => (
                          <td key={c.key} className="px-1 py-1.5 text-center">
                            <span
                              aria-label={r.on.has(c.key) ? `${r.ticker} on ${c.name}` : undefined}
                              className={`mx-auto block size-2.5 ${r.on.has(c.key) ? 'bg-cherry' : 'border border-z4'}`}
                            />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="mt-3 text-[12px] text-z8">
                  First 18 of {m.rows.length}. Prices from the SODAX oracle, refreshed every five minutes on this page and live in the terminal.
                </p>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* How a trade moves. */}
      <section className="border-t border-hair" aria-labelledby="route-h">
        <div className="mx-auto max-w-[1280px] px-5 py-16 md:px-8 md:py-24">
          <h2 id="route-h" className="h-display max-w-[16ch] text-[clamp(32px,4vw,52px)]">
            Sign once. Solvers do the rest.
          </h2>
          <div className="mt-12 flex items-center gap-3 md:gap-5" aria-hidden="true">
            <span className="shrink-0 border border-z5 px-3 py-2 text-[13px]">Base · USDC</span>
            <span className="h-px flex-1 bg-cherry" />
            <span className="flex shrink-0 items-center gap-2 text-[13px] text-z9">
              <Mark size={22} /> Sonic hub
            </span>
            <span className="h-px flex-1 bg-cherry" />
            <span className="shrink-0 border border-cherry px-3 py-2 text-[13px]">Solana · NVDAx</span>
          </div>
          <div className="mt-12 grid gap-10 md:grid-cols-3">
            {[
              ['Quote', 'The SODAX API prices the route from any token on any network to any other, partner fee included, before you touch a wallet.'],
              ['Sign on the source', 'One transaction on the chain you pay from. No bridging step, no gas on the destination, no wrapped detours.'],
              ['Filled by solvers', 'The intent settles through the Sonic hub. Market orders fill in seconds; limit orders rest on the book until the price is there.'],
            ].map(([t, d]) => (
              <div key={t} className="border-t border-hair pt-5">
                <h3 className="text-[15px] font-semibold text-z10">{t}</h3>
                <p className="mt-2 text-[14px] leading-relaxed text-z8">{d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Everything in the box. */}
      <section className="border-t border-hair" aria-labelledby="box-h">
        <div className="mx-auto grid max-w-[1280px] gap-10 px-5 py-16 md:grid-cols-12 md:px-8 md:py-24">
          <h2 id="box-h" className="h-display text-[clamp(32px,4vw,52px)] md:col-span-5">
            Four desks, one ticket.
          </h2>
          <dl className="grid gap-x-10 gap-y-8 sm:grid-cols-2 md:col-span-7">
            {[
              ['Trade', 'Market and limit orders across every network the API lists. Candles from the SODAX oracle. Cancel resting orders in one click.'],
              ['Earn', 'Supply and borrow across chains in the SODAX money market. Leverage Yield vaults loop weETH, wstETH and JitoSOL in one deposit. Stake SODA.'],
              ['Portfolio', 'Balances, money-market position and every intent you have sent, per network, read from the SODAX API.'],
              ['Markets', 'The open order book by route, money-market reserves, solver fills, all live.'],
            ].map(([t, d]) => (
              <div key={t}>
                <dt className="text-[15px] font-semibold text-z10">{t}</dt>
                <dd className="mt-2 text-[14px] leading-relaxed text-z8">{d}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section className="border-t border-hair">
        <div className="mx-auto flex max-w-[1280px] flex-col items-start gap-6 px-5 py-16 md:flex-row md:items-end md:justify-between md:px-8 md:py-20">
          <p className="h-display max-w-[18ch] text-[clamp(32px,4vw,52px)]">Open the terminal.</p>
          <Link href="/app" className="flex h-12 items-center rounded-[2px] bg-cherry px-6 text-[15px] font-semibold text-white hover:bg-[oklch(0.6_0.2_355)]">
            Start trading
          </Link>
        </div>
      </section>

      <footer className="border-t border-hair">
        <div className="mx-auto flex max-w-[1280px] flex-col gap-3 px-5 py-8 text-[12px] text-z8 md:flex-row md:justify-between md:px-8">
          <span>Built on the SODAX API. Nothing here is financial advice; tokenized stocks carry issuer and market risk.</span>
          <span className="flex gap-5">
            <a href="https://sodax.com" className="hover:text-z10">
              sodax.com
            </a>
            <a href="https://docs.sodax.com" className="hover:text-z10">
              Docs
            </a>
            <a href="https://github.com/hazy2go/sodax-terminal" className="hover:text-z10">
              Source
            </a>
          </span>
        </div>
      </footer>
    </div>
  );
}
