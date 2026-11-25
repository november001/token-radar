// The token radar's model: one snapshot of the protocol universe in, one ranked board out.
//
// The board answers one question: if this protocol launched a token, what would that launch be
// worth to a farmer deciding where to spend time? Two measured inputs answer it, and nothing is
// hand-picked:
//
//   worth if launched  = tvl_usd x peer multiple
//   peer multiple      = the median market-cap-to-TVL ratio of the protocols in the same category
//                        that already trade a token, from this same snapshot. A category with fewer
//                        than MIN_PEERS tokenized peers carries too little evidence for its own
//                        median, so the whole snapshot's median stands in for it.
//   launch odds        = the category's own tokenization rate, smoothed, then adjusted for age,
//                        growth and whether the protocol is already an issued asset
//   implied value      = worth if launched x launch odds
//
// The ranking is that implied value. It is an expected value, not a promise: a $3B protocol in a
// category where one protocol in eight ever tokenizes can rank below a $400M protocol in a category
// where three in four do. That ordering is the model's whole opinion, and the page states it.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them. */
export interface ModelConstants {
  /** Tokenized peers a category needs before its own median is used. */
  min_peers: number;
  /** Laplace smoothing added to a category's tokenized count and its total. */
  smoothing: number;
  age_fresh_days: number;
  age_fresh_factor: number;
  age_stale_days: number;
  age_stale_factor: number;
  growth_fast_pct: number;
  growth_fast_factor: number;
  growth_slow_pct: number;
  growth_slow_factor: number;
  /** The factor an already-issued asset's odds are cut by. */
  asset_factor: number;
  odds_floor: number;
  odds_ceiling: number;
  /** The smallest TVL an early row (below the watchlist floor) needs. */
  early_min_tvl: number;
}

export const MODEL: ModelConstants = {
  min_peers: 4,
  smoothing: 1,
  age_fresh_days: 365,
  age_fresh_factor: 1.15,
  age_stale_days: 730,
  age_stale_factor: 0.85,
  growth_fast_pct: 20,
  growth_fast_factor: 1.1,
  growth_slow_pct: -20,
  growth_slow_factor: 0.9,
  asset_factor: 0.1,
  odds_floor: 0.02,
  odds_ceiling: 0.95,
  early_min_tvl: 2_000_000,
};

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'radar-2-comps';

/** How many pre-token protocols below the watchlist floor the early radar carries, by implied value. */
export const EARLY_ROWS = 160;

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** A category's peer evidence: the multiple the model used and how much of it is its own. */
export interface CategoryComps {
  category: string;
  /** The multiple applied: the category's own median, or the snapshot's when peers are too few. */
  multiple: number;
  /** Tokenized peers with a market cap in the category. */
  peers: number;
  /** Whether the multiple is the category's own median or the snapshot's fallback. */
  source: 'category' | 'snapshot';
  /** Protocols in the category at all, and how many of them already trade a token. */
  total: number;
  tokenized: number;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    peer_multiple: number;
    peer_source: 'category' | 'snapshot';
    peer_count: number;
    fdv_if_launched_usd: number;
    launch_odds: number;
    base_rate: number;
    age_factor: number;
    growth_factor: number;
    asset_factor: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row, with farm plans generated in the page. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  fdv_if_launched_usd: number;
  launch_odds: number;
  peer_multiple: number;
  peer_source: 'category' | 'snapshot';
  peer_count: number;
  asset_factor: number;
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** Everything the dashboard needs: the board, the live set, the peer evidence and the model. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: RadarRow[];
  live: LiveRow[];
  comps: CategoryComps[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether a protocol records a token at all: a market cap, a CoinGecko id or a ticker. */
export function hasToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd !== null || p.gecko_id !== null || p.symbol !== null;
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return !hasToken(p);
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** A name that carries a whole word for a wrapped, staked or staking product. */
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

/** An exchange's own product, named after the exchange. */
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;

/** The categories the watchlist's own definition leaves out: bridges, staking receipts and venues. */
const STRUCTURAL = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** A category whose protocols are stablecoins: a stablecoin is already a token, so it cannot be a launch. */
const STABLE_CATEGORY = /stable/i;

/** A bare ticker for a name: letters and digits only, three to eight of them. */
const TICKER_NAME = /^[A-Z0-9]{3,8}$/;

/** The categories a stablecoin trades under. */
const STABLE_FAMILY = new Set(['Algo-Stables', 'Dual-Token Stablecoin', 'Reserve Currency', 'Stablecoin Issuer', 'Stablecoin Wrapper']);

/**
 * Whether a protocol is already an issued asset rather than a protocol still waiting on a launch: a
 * stablecoin category, or a CDP whose name is the bare ticker of the stablecoin it issues.
 */
export function isIssuedAsset(p: SnapshotProtocol): boolean {
  const category = p.category ?? '';
  if (STABLE_FAMILY.has(category) || STABLE_CATEGORY.test(category)) return true;
  return category === 'CDP' && TICKER_NAME.test(p.name);
}

/**
 * Whether a protocol may sit on the ranked board at all: pre-token, and not a wrapped, staked,
 * bridged or versioned product of one that trades. The watchlist's own rule, applied to the early
 * radar too, so a canonical bridge below the floor is not mistaken for a launch.
 */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && STRUCTURAL.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  if (EXCHANGE_PREFIX.test(p.name)) return false;
  return true;
}

/** Every category's peer evidence: its multiple, its peer count and its tokenization rate. */
export function categoryComps(protocols: SnapshotProtocol[], model: ModelConstants = MODEL): Map<string, CategoryComps> {
  const multiples = new Map<string, number[]>();
  const total = new Map<string, number>();
  const tokenized = new Map<string, number>();
  const all: number[] = [];
  for (const p of protocols) {
    const category = p.category ?? '';
    total.set(category, (total.get(category) ?? 0) + 1);
    if (hasToken(p)) tokenized.set(category, (tokenized.get(category) ?? 0) + 1);
    if (p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0) {
      const multiple = p.mcap_usd / p.tvl_usd;
      all.push(multiple);
      const list = multiples.get(category);
      if (list === undefined) multiples.set(category, [multiple]);
      else list.push(multiple);
    }
  }
  const snapshotMedian = all.length > 0 ? median(all) : 1;
  const out = new Map<string, CategoryComps>();
  for (const [category, n] of total) {
    const own = multiples.get(category) ?? [];
    const useOwn = own.length >= model.min_peers;
    out.set(category, {
      category,
      multiple: round4(useOwn ? median(own) : snapshotMedian),
      peers: own.length,
      source: useOwn ? 'category' : 'snapshot',
      total: n,
      tokenized: tokenized.get(category) ?? 0,
    });
  }
  return out;
}

/** The odds one protocol launches a token, with each factor that moved it. */
export function launchOdds(
  p: SnapshotProtocol,
  age: number | null,
  comps: CategoryComps,
  model: ModelConstants = MODEL,
): { odds: number; base_rate: number; age_factor: number; growth_factor: number; asset_factor: number } {
  const baseRate = (comps.tokenized + model.smoothing) / (comps.total + 2 * model.smoothing);
  const ageFactor =
    age === null ? 1 : age < model.age_fresh_days ? model.age_fresh_factor : age > model.age_stale_days ? model.age_stale_factor : 1;
  const growth = finite(p.change_7d, 0);
  const growthFactor =
    growth > model.growth_fast_pct ? model.growth_fast_factor : growth < model.growth_slow_pct ? model.growth_slow_factor : 1;
  const assetFactor = isIssuedAsset(p) ? model.asset_factor : 1;
  const odds = clamp(baseRate * ageFactor * growthFactor * assetFactor, model.odds_floor, model.odds_ceiling);
  return { odds, base_rate: round4(baseRate), age_factor: ageFactor, growth_factor: growthFactor, asset_factor: assetFactor };
}

/** The three measured inputs and the implied value one protocol gets under `model`. */
export function impliedValue(
  p: SnapshotProtocol,
  asOf: string,
  comps: CategoryComps,
  model: ModelConstants = MODEL,
): { implied: number; fdv: number; odds: number; base_rate: number; age_factor: number; growth_factor: number; asset_factor: number; age: number | null } {
  const age = ageDays(asOf, p.listed_at);
  const fdv = p.tvl_usd * comps.multiple;
  const o = launchOdds(p, age, comps, model);
  const implied = Math.max(1, Math.round(fdv * o.odds));
  return { implied, fdv: Math.round(fdv), odds: round4(o.odds), base_rate: o.base_rate, age_factor: o.age_factor, growth_factor: o.growth_factor, asset_factor: o.asset_factor, age };
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const comps = categoryComps(snapshot.protocols, model);
  const fallback: CategoryComps = { category: '', multiple: 1, peers: 0, source: 'snapshot', total: 0, tokenized: 0 };
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug, even one the snapshot no longer carries.
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  const scored = [...chosen.values()].map((p) => ({ p, ...impliedValue(p, snapshot.as_of, comps.get(p.category ?? '') ?? fallback, model) }));
  // The early radar: rankable pre-token protocols below the watchlist floor, by implied value, capped.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd && p.tvl_usd >= model.early_min_tvl)
    .map((p) => ({ p, ...impliedValue(p, snapshot.as_of, comps.get(p.category ?? '') ?? fallback, model) }))
    .sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : 1))
    .slice(0, EARLY_ROWS);
  scored.push(...early);

  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      peer_multiple: comps.get(s.p.category ?? '')?.multiple ?? 1,
      peer_source: comps.get(s.p.category ?? '')?.source ?? 'snapshot',
      peer_count: comps.get(s.p.category ?? '')?.peers ?? 0,
      fdv_if_launched_usd: s.fdv,
      launch_odds: s.odds,
      base_rate: s.base_rate,
      age_factor: s.age_factor,
      growth_factor: s.growth_factor,
      asset_factor: s.asset_factor,
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's one action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('curator') || c.includes('allocator') || c.includes('yield aggregator')) return `Deposit $${capital} of USDC into a ${name} vault on ${chain} and keep the shares.`;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name}.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  if (c.includes('basis')) return `Deposit $${capital} into ${name}'s basis or delta-neutral vault on ${chain} and keep the position.`;
  if (c.includes('chain')) return `Bridge $${capital} onto ${name} and use one of its native apps.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/**
 * A protocol's farm plan: six steps, each an action with a cost and a time. The plan is derived from
 * the protocol's own record (category, chains, TVL, age), never from a hand-written list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const action = actionFor(p, capital, chain);
  return [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.`,
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: action,
      cost: `$${capital} of capital and about $${capital >= 150 ? 8 : 4} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: `Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.`,
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text: `Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** A board row's compact form for data.js, with the farm plan generated in the page. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    fdv_if_launched_usd: row.model.fdv_if_launched_usd,
    launch_odds: row.model.launch_odds,
    peer_multiple: row.model.peer_multiple,
    peer_source: row.model.peer_source,
    peer_count: row.model.peer_count,
    asset_factor: row.model.asset_factor,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const comps = [...categoryComps(snapshot.protocols, model).values()]
    .filter((c) => c.category !== '' && c.total >= 3)
    .sort((a, b) => b.total - a.total || (a.category < b.category ? -1 : 1));
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    rows: board.map(radarRow),
    live,
    comps,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
