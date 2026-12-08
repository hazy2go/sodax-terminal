# Design

Visual system for SODAX Terminal, recorded from the built world (December 2026 rebuild).
Terminal mode: **Operate**. Landing (`/`) mode: **Persuade**.
Direction: **Swiss annual report that trades** (seed `220cb6a5583c41af`). Replaces Event Display.

## Thesis

International Typographic Style applied to a live cross-chain book: a press-black page,
a strict grid, hairline rules, large tabular figures, one accent. It refuses the neon DeFi
dashboard and the centred swap card. The product's real shape (source chain, Sonic hub,
destination chain) is drawn once, in the ticket, and lights up when a quote lands.

## Colour

Neutrals come only from an eleven-step warm ramp (`--z0` to `--z10`). Nothing else is grey.

| Token | Value | Role |
|---|---|---|
| `--z0` | `#0b0b0a` | page ground |
| `--z1` | `#111110` | dialogs, row hover |
| `--z2` | `#171715` | inner wells, faint row rules |
| `--z3` | `#1e1e1c` | segmented-control track, skeletons, bar tracks |
| `--z4` | `#282825` | hairlines (`--hair`), chip borders |
| `--z5` | `#383833` | input borders, scrollbars |
| `--z6`..`--z7` | `#55534c`, `#7d7a71` | placeholder, disabled, tertiary text |
| `--z8` | `#a6a399` | secondary text, labels (7.6:1 on z0) |
| `--z9` | `#d2cfc5` | body figures |
| `--z10` | `#f3f1ea` | paper-white ink |
| `--cherry` | `oklch(0.66 0.2 355)` / `#ea5098` | the one accent: primary action, selected listing, lit route, composition-bar lead |
| `--cherry-ink` | `oklch(0.76 0.15 355)` | accent as text on dark |
| `--up` | `oklch(0.8 0.15 162)` | positive, filled, connected |
| `--down` | `oklch(0.7 0.18 35)` | negative, failed, errors |
| `--caution` | `oklch(0.84 0.14 85)` | stale oracle, showcase badge, frozen reserves, unwired families |

One hue per state. Up and down are always signed with a real minus sign (U+2212).

## Type

- Geist for text and display. Display: weight 600, tracking -0.035em, line-height 0.95 (`.h-display`).
- Geist with tabular figures (`.fig`) for large figures.
- Geist Mono with `tnum` and slashed zero (`.num`) for table data, prices, amounts, addresses. Mono is for data only.
- Labels (`.label`): 11px Geist medium in `--z8`. No tracked-caps eyebrows, no section numbers.
- Body 13px in the terminal, 14 to 16px on the landing page.

## Shape and depth

2px radius everywhere (3px on dialogs). Depth is 1px hairlines and the ramp steps; no
shadows, glass, glow or gradients. Sections are a 36px header on a hairline (`Section`).

## Signature: the proportional figure

A large tabular numeral with a 3px composition bar beneath it (`Figure` in
`components/common/States.tsx`). The first segment carries the accent. Used for net worth
(wallet vs supplied), money-market utilisation, and the landing-page live figures.

## Motion

One authored moment: the route diagram (`RouteDiagram`). When a quote lands, the two wires
fill left to right in cherry (500ms, `cubic-bezier(0.16,1,0.3,1)`, second wire delayed
300ms) and the hub square lights. Everything else is a colour transition. `prefers-reduced-motion`
collapses all of it.

## Components

- Top bar: wordmark, four plain-text tabs with a 1px underline, oracle age, Connect.
  On mobile the tabs move to a fixed bottom bar.
- Ticket: Market/Limit tabs, Pay and Receive at 28px mono, route diagram, terms list, a
  single full-width cherry action whose label states the exact blocker when disabled.
- Stock board: one row per underlying, one chain chip per listing; selected chip is cherry.
- Tables: hairline rows, right-aligned mono figures, utilisation as a 3px bar.
- States: `Skel` pulses on `--z3`; `ErrorLine` is a 2px down-coloured rule with Retry;
  `EmptyState` is a title and one sentence, left-aligned.
- Cancelled orders stay listed, struck through and stamped CANCELLED.

## Interaction details

Text selection is cherry at 45%. Caret is cherry. Focus is a 1px `--z9` outline offset 2px.
Scrollbars use `--z5` on transparent.
