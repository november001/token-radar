# november001/token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/november001/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/november001/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A pre-token protocol radar: it reads one sealed DefiLlama snapshot, prices what each tokenless
protocol's launch would be worth, multiplies that by the odds it launches at all, and renders the
ranked board as a static dashboard with a detail view, filters and a farm plan per protocol.

## The model

Two measured inputs, no hand-picked rows:

```
worth if launched = TVL × median( mcap_usd / tvl_usd ) over tokenized peers in the same category
launch odds       = category tokenization rate × age factor × growth factor × asset factor
implied value     = worth if launched × launch odds
```

The peer multiple is the median market-cap-to-TVL ratio of the protocols in the same category that
already trade a token, computed from the same snapshot. A category with fewer than four tokenized
peers carries too little evidence for its own median, so the whole snapshot's median stands in and
the row says so. Launch odds come from the category's own tokenization rate, smoothed, then moved by
the protocol's age, its seven-day growth, and whether it is already an issued asset rather than a
protocol waiting on a launch.

That ordering is the point. Ranking by TVL alone puts the largest protocols first, which is backwards
for anyone choosing where to spend time: the largest are usually the ones that deliberately stayed
tokenless. Of the 39 risk curators in the snapshot, 5 trade a token; of the 99 DEXs, 73 do.

Bridges, canonical bridges, liquid staking and restaking receipts, restaked BTC and centralized
exchanges are excluded: each is a claim on an asset that already trades, not a protocol waiting on a
launch of its own. So are wrapped and staked products, versioned pools, and stablecoins — a stablecoin
is already a token, so a stablecoin category, or a CDP named as a bare ticker, has its odds cut to a
tenth rather than being ranked as a launch.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input /path/to/token-radar-01-kit/input/snapshot.json
```

Node 22.18 or later, standard library only, no install and no network. The program writes
`out/board.json`, `out/data.js`, `out/dashboard/`, `out/screenshots/` and `out/dossier.json` — the
last being the artifact the judge reads, built by the vendored `vendor/makefun-board.ts`.

Open `out/dashboard/index.html` directly from disk: the page fetches nothing, so it renders from a
`file://` URL with no server.

## What is in here

| Path | What it is |
| --- | --- |
| `main.ts` | The entry point: read the snapshot, score, write the board, the data, the dossier. |
| `lib/model.ts` | The model: peer comps, launch odds, implied value, the gate's shape. |
| `dashboard/` | The page: `index.html`, `app.css`, `app.js`. No framework, no network. |
| `screenshots/` | The board, a protocol's detail view and a filtered view. |
| `vendor/makefun-board.ts` | make.fun's dossier library, copied byte for byte from the kit. |
| `.makefun/owner.json` | The account wallet that entered this repository. |

---

<sub>Entered on [make.fun](https://make.fun/?ref=9ek97kh5&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>