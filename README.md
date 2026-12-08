# SODAX Terminal

Every chain. Every stock. One terminal. A cross-chain trading terminal on the SODAX HTTP API:
market and limit orders between every network the API lists, every tokenized stock on every
chain it trades on, Leverage Yield vaults, the SODAX money market and SODA staking.

**Live:** https://sodax-terminal.vercel.app · the terminal itself is at `/app`.

## Sections

| Section | What it does |
|---|---|
| **Trade** | Oracle candles, market and limit ticket with a live route diagram, the stock board (every `isRwa` token, grouped by name, one chip per chain) |
| **Earn** | Leverage Yield vaults (deposit and withdraw to any token on any network, share balance and max withdraw, all over HTTP), money-market reserves with supply / withdraw / borrow / repay, SODA staking |
| **Portfolio** | Per network: wallet balances, money-market position, intent history with cancel, orders sent from this browser |
| **Markets** | Supplied and borrowed totals, the open order book by route, solver fills, reserves |

## How it talks to SODAX

- `app/api/sodax/[...path]/route.ts` is an allowlisted, rate-limited proxy. It adds `x-api-key`
  from `SODAX_API_KEY` server-side and injects the partner fee into every pricing and build call.
- Swaps, limit orders, cancels, status, and leverage-vault deposits and withdrawals use `/v1/swaps/*` and
  `/v1/leverage-yield/*`. Reads use `/v1/be/*` (config, reserves, positions, order book, oracle).
- The wallet signs exactly what the API built (`lib/signer.ts`), then `submit-tx` hands the hash back.
- `@sodax/sdk@2.4.0` is used only for money-market writes, SODA staking, and hub-wallet derivation
  (`lib/sdk.ts`), loaded on demand.
- Wallets: `@sodax/wallet-sdk-react@2.4.0`, all fourteen chain families mounted.

`?showcase=1` runs the ticket's phases on a timer and shows sample portfolio data. Nothing is signed.

## Develop

```bash
cp .env.example .env.local   # add SODAX_API_KEY
npm install
npm run dev                  # http://localhost:3304
npm run typecheck && npm run build
```
