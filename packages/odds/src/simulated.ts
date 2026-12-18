import {
  FUTURES_MIN_PROB,
  FUTURES_OVERROUND,
  futuresMarketId,
  futuresSelectionId,
  futuresTitle,
  noVigProbabilities,
  seasonBounds,
  seasonIdFor,
  type EventStatus,
  type FuturesMarketSnapshot,
  type FuturesResult,
  type League,
  type LiveState,
  type Market,
  type PlayerStatLine,
  type PropType,
  type Selection,
  type SportEvent,
} from "@alg/core";
import type { LegProbabilityQuery, OddsProvider, ProviderSnapshot } from "./provider";
import { rngFor, type Rng } from "./prng";

// Every output of this provider is a pure function of (seed, event id, now) — plus the
// requested window for listEvents. There is no mutable state, so call order never matters.

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** Fictional names only. Deliberately avoids real NFL/NBA nicknames and real cities' teams. */
const TEAM_NAMES: Record<League, readonly string[]> = {
  NFL: [
    "Harbor City Riptide",
    "Neon Valley Voltwolves",
    "Glacier Peak Yetis",
    "Desert Mesa Scorpions",
    "Foggy Pier Pufferfish",
    "Redwood Ridge Lumberjacks",
    "Capital Dome Sentinels",
    "Sunset Strip Sidewinders",
    "Iron Bay Anchors",
    "Mammoth Springs Muskrats",
    "Cloudtop Condors",
    "Velvet Harbor Octopi",
    "Northwind Narwhals",
    "Copper Canyon Badgers",
    "Lantern Falls Hedgehogs",
    "Ember Bluff Dragonflies",
  ],
  NBA: [
    "Moonlit Marsh Frogs",
    "Stardust Comets",
    "Gravity Falls Gizmos",
    "Rustbelt Rocketeers",
    "Salt Flats Saguaros",
    "Pinecrest Porcupines",
    "Tidewater Turtles",
    "Ironbridge Blacksmiths",
    "Fog Harbor Ferries",
    "Crystal Cave Bats",
    "Solar Flare Foxes",
    "Prairie Storm Bison",
    "Marigold Mountain Mongooses",
    "Sugar Maple Syrups",
    "Silverfin Swordfish",
    "Orchard Hill Owls",
  ],
};

/** Fictional teams per league, for fandom picks. `id` is a stable slug of the name. */
export const SIM_TEAMS: Record<League, readonly { id: string; name: string }[]> = {
  NFL: TEAM_NAMES.NFL.map((name) => ({ id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""), name })),
  NBA: TEAM_NAMES.NBA.map((name) => ({ id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""), name })),
};

const LEAGUE_CONFIG: Record<
  League,
  {
    prefix: string;
    homeAdvantage: number;
    marginSd: number;
    ratingSd: number;
    paceSd: number;
    baseTotal: number;
    totalSd: number;
    durationMs: number;
  }
> = {
  NFL: {
    prefix: "nfl",
    homeAdvantage: 2,
    marginSd: 13.5,
    ratingSd: 4,
    paceSd: 1.5,
    baseTotal: 44,
    totalSd: 10,
    durationMs: 3 * HOUR_MS + 15 * MINUTE_MS,
  },
  NBA: {
    prefix: "nba",
    homeAdvantage: 2.5,
    marginSd: 12,
    ratingSd: 5,
    paceSd: 3,
    baseTotal: 224,
    totalSd: 17,
    durationMs: 2 * HOUR_MS + 30 * MINUTE_MS,
  },
};

/** Exported so tests can assert core's SGP model mirrors the feed. */
export const SIM_LEAGUE_CONFIG = LEAGUE_CONFIG;

const LEAGUES: readonly League[] = ["NFL", "NBA"];
const BOOK_OVERROUND = 1.045; // ~4.5% total vig on the moneyline, split proportionally
const PROB_MIN = 0.1; // keeps favourite prices inside a sane range
const PROB_MAX = 0.9;
const ODDS_DRIFT_BUCKET_MS = 6 * HOUR_MS;
const MAX_DRIFT_CENTS = 10;
const CANCEL_RATE = 1 / 200;
const NFL_TIE_RATE = 0.003;

const ID_PATTERN = /^sim-(nba|nfl)-(\d{4}-\d{2}-\d{2})-(\d+)$/;

interface Fixture {
  id: string;
  league: League;
  index: number;
  homeIdx: number;
  awayIdx: number;
  startsAt: Date;
  homeTeam: string;
  awayTeam: string;
  /** expected home margin in points (rating difference + home advantage) */
  expectedMargin: number;
  expectedTotal: number;
  cancelled: boolean;
}

// ---------- small math helpers ----------

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

/** Abramowitz & Stegun 7.1.26 (max abs error ~1.5e-7). */
function erf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const poly =
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t;
  return sign * (1 - poly * Math.exp(-ax * ax));
}

function normalCdf(z: number): number {
  return 0.5 * (1 + erf(z / Math.SQRT2));
}

function round5(x: number): number {
  return Math.round(x / 5) * 5;
}

/** Probability (0,1) -> American odds, rounded to nearest 5. Never inside (-100, 100). */
function toAmerican(prob: number): number {
  if (prob >= 0.5) return -round5((100 * prob) / (1 - prob));
  return round5((100 * (1 - prob)) / prob);
}

function shuffled(rng: Rng, n: number): number[] {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

// ---------- time helpers ----------

function dayStartMs(ms: number): number {
  return Math.floor(ms / DAY_MS) * DAY_MS;
}

function isoDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Start times (minutes after UTC midnight) of the league's games on this day. */
function slotMinutes(league: League, dayMs: number): number[] {
  if (league === "NBA") return [0, 60, 120, 210]; // 00:00, 01:00, 02:00, 03:30
  const dow = new Date(dayMs).getUTCDay();
  if (dow === 0) return [17 * 60, 17 * 60, 20 * 60 + 25, 20 * 60 + 25]; // Sunday
  if (dow === 1 || dow === 5) return [15]; // Monday and Friday 00:15
  return [];
}

// ---------- fixtures ----------

function teamProfile(seed: string, league: League, idx: number): { rating: number; pace: number } {
  const cfg = LEAGUE_CONFIG[league];
  const rating = clamp(
    rngFor(`${seed}|rating|${league}|${idx}`).normal(0, cfg.ratingSd),
    -2 * cfg.ratingSd,
    2 * cfg.ratingSd,
  );
  const pace = clamp(
    rngFor(`${seed}|pace|${league}|${idx}`).normal(0, cfg.paceSd),
    -2 * cfg.paceSd,
    2 * cfg.paceSd,
  );
  return { rating, pace };
}

/** All fixtures of one league on one UTC day. Matchups depend only on (seed, league, date). */
function fixturesForDay(seed: string, league: League, dayMs: number): Fixture[] {
  const minutes = slotMinutes(league, dayMs);
  if (minutes.length === 0) return [];
  const cfg = LEAGUE_CONFIG[league];
  const names = TEAM_NAMES[league];
  const dayKey = isoDay(dayMs);
  const order = shuffled(rngFor(`${seed}|matchups|${league}|${dayKey}`), names.length);

  return minutes.map((minute, index) => {
    const homeIdx = order[2 * index]!;
    const awayIdx = order[2 * index + 1]!;
    const home = teamProfile(seed, league, homeIdx);
    const away = teamProfile(seed, league, awayIdx);
    const id = `sim-${cfg.prefix}-${dayKey}-${index}`;
    return {
      id,
      league,
      index,
      homeIdx,
      awayIdx,
      startsAt: new Date(dayMs + minute * MINUTE_MS),
      homeTeam: names[homeIdx]!,
      awayTeam: names[awayIdx]!,
      expectedMargin: home.rating - away.rating + cfg.homeAdvantage,
      expectedTotal: cfg.baseTotal + home.pace + away.pace,
      cancelled: rngFor(`${seed}|cancel|${id}`).next() < CANCEL_RATE,
    };
  });
}

function parseEventId(id: string): { league: League; dayMs: number } | null {
  const m = ID_PATTERN.exec(id);
  if (!m) return null;
  const dayKey = m[2]!;
  const dayMs = Date.parse(`${dayKey}T00:00:00.000Z`);
  if (Number.isNaN(dayMs) || isoDay(dayMs) !== dayKey) return null;
  return { league: m[1] === "nba" ? "NBA" : "NFL", dayMs };
}

function findFixture(seed: string, id: string): Fixture | null {
  const parsed = parseEventId(id);
  if (!parsed) return null;
  return fixturesForDay(seed, parsed.league, parsed.dayMs).find((f) => f.id === id) ?? null;
}

// ---------- status, scores ----------

function statusAt(f: Fixture, nowMs: number): EventStatus {
  if (f.cancelled) return "cancelled";
  const start = f.startsAt.getTime();
  if (nowMs < start) return "scheduled";
  if (nowMs < start + LEAGUE_CONFIG[f.league].durationMs) return "live";
  return "final";
}

/** Final scores are a function of the fixture only, so they never change once final. */
function finalScore(seed: string, f: Fixture): { homeScore: number; awayScore: number } {
  const cfg = LEAGUE_CONFIG[f.league];
  const rng = rngFor(`${seed}|score|${f.id}`);
  const margin = rng.normal(f.expectedMargin, cfg.marginSd);
  const total = rng.normal(f.expectedTotal, cfg.totalSd);
  let home = Math.max(0, Math.round((total + margin) / 2));
  let away = Math.max(0, Math.round((total - margin) / 2));

  if (f.league === "NBA") {
    if (home === away) {
      // overtime: both sides score, then never a tie
      home += 2 + rng.int(0, 7);
      away += 2 + rng.int(0, 7);
      if (home === away) home += 1;
    }
  } else if (rng.next() < NFL_TIE_RATE) {
    away = home;
  } else if (home === away) {
    home += 1;
  }
  return { homeScore: home, awayScore: away };
}

function toSportEvent(seed: string, f: Fixture, nowMs: number): SportEvent {
  const status = statusAt(f, nowMs);
  const score = status === "final" ? finalScore(seed, f) : null;
  return {
    id: f.id,
    league: f.league,
    homeTeam: f.homeTeam,
    awayTeam: f.awayTeam,
    startsAt: f.startsAt,
    status,
    homeScore: score?.homeScore ?? null,
    awayScore: score?.awayScore ?? null,
    playerStats: score ? finalPlayerStats(seed, f, score) : null,
    ...(status === "live" ? { live: liveStateAt(seed, f, nowMs) } : {}),
  };
}

// ---------- live (in-play) ----------

const LIVE_STEPS: Record<League, number> = { NBA: 48, NFL: 60 }; // scoring updates: one per game minute
const LIVE_PRICE_BUCKET_MS = 5_000; // live prices are constant inside each 5 s bucket
const LIVE_SUSPEND_ELAPSED = 0.95; // live markets suspend in the last 5% of the game
const LIVE_MIN_REMAINING = 0.01;

/** Cumulative share of a side's final score reached after each step (monotone, 0 -> 1). */
function cumulativePath(seed: string, f: Fixture, side: "home" | "away"): number[] {
  const steps = LIVE_STEPS[f.league];
  const rng = rngFor(`${seed}|livepath|${f.id}|${side}`);
  const w = Array.from({ length: steps }, () => 0.25 + rng.next());
  const total = w.reduce((a, b) => a + b, 0);
  const cum = [0];
  for (const x of w) cum.push(cum[cum.length - 1]! + x / total);
  cum[steps] = 1;
  return cum;
}

function fractionElapsed(f: Fixture, nowMs: number): number {
  const dur = LEAGUE_CONFIG[f.league].durationMs;
  return clamp((nowMs - f.startsAt.getTime()) / dur, 0, 1);
}

/** Score at a given fraction of the game; always <= the final score and monotone in time. */
function liveScoreAt(seed: string, f: Fixture, fraction: number): { home: number; away: number } {
  const fin = finalScore(seed, f);
  if (fraction >= 1) return { home: fin.homeScore, away: fin.awayScore };
  const steps = LIVE_STEPS[f.league];
  const i = Math.min(steps - 1, Math.floor(fraction * steps));
  return {
    home: Math.round(fin.homeScore * cumulativePath(seed, f, "home")[i]!),
    away: Math.round(fin.awayScore * cumulativePath(seed, f, "away")[i]!),
  };
}

function liveStateAt(seed: string, f: Fixture, nowMs: number): LiveState {
  const elapsed = fractionElapsed(f, nowMs);
  const score = liveScoreAt(seed, f, elapsed);
  const minutesTotal = f.league === "NBA" ? 48 : 60;
  const periodMin = minutesTotal / 4;
  const played = elapsed * minutesTotal;
  const period = Math.min(3, Math.floor(played / periodMin));
  const left = Math.max(0, periodMin - (played - period * periodMin));
  const mm = Math.floor(left);
  const ss = Math.floor((left - mm) * 60);
  return {
    homeScore: score.home,
    awayScore: score.away,
    elapsed,
    period: `Q${period + 1}`,
    clock: `${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}`,
  };
}

interface LiveModel {
  /** current score */
  h: number;
  a: number;
  /** fraction of the game still to play (bucketed to 5 s, floored) */
  r: number;
  suspended: boolean;
}

function liveModel(seed: string, f: Fixture, nowMs: number): LiveModel {
  const dur = LEAGUE_CONFIG[f.league].durationMs;
  const bucketed = Math.floor((nowMs - f.startsAt.getTime()) / LIVE_PRICE_BUCKET_MS) * LIVE_PRICE_BUCKET_MS;
  const elapsed = clamp(bucketed / dur, 0, 1);
  const score = liveScoreAt(seed, f, fractionElapsed(f, nowMs));
  return { h: score.home, a: score.away, r: Math.max(LIVE_MIN_REMAINING, 1 - elapsed), suspended: elapsed >= LIVE_SUSPEND_ELAPSED };
}

/** P(home wins) given the live state (no clamp). */
function liveHomeWinProb(f: Fixture, m: LiveModel): number {
  const cfg = LEAGUE_CONFIG[f.league];
  return normalCdf((m.h - m.a + f.expectedMargin * m.r) / (cfg.marginSd * Math.sqrt(m.r)));
}

/** P(home covers `line`) given the live state. */
function liveSpreadProb(f: Fixture, m: LiveModel, side: "home" | "away", line: number): number {
  const cfg = LEAGUE_CONFIG[f.league];
  const margin = m.h - m.a + f.expectedMargin * m.r;
  const sd = cfg.marginSd * Math.sqrt(m.r);
  return normalCdf(((side === "home" ? margin : -margin) + line) / sd);
}

function liveTotalMean(f: Fixture, m: LiveModel): number {
  return m.h + m.a + f.expectedTotal * m.r;
}
function liveOverProb(f: Fixture, m: LiveModel, line: number): number {
  const sd = LEAGUE_CONFIG[f.league].totalSd * Math.sqrt(m.r);
  return 1 - normalCdf((line - liveTotalMean(f, m)) / sd);
}

function clampQ(q: number): number {
  return clamp(q, 0.015, 0.97);
}

function liveMoneyline(seed: string, f: Fixture, marketId: string, m: LiveModel): Selection[] {
  const pHome = clamp(liveHomeWinProb(f, m), 0.02, 0.98);
  const qHome = clampQ(pHome * BOOK_OVERROUND);
  const qAway = clampQ((1 - pHome) * BOOK_OVERROUND);
  return [
    { id: `${marketId}-home`, marketId, side: "home", americanOdds: toAmerican(qHome), line: null },
    { id: `${marketId}-away`, marketId, side: "away", americanOdds: toAmerican(qAway), line: null },
  ];
}

function liveTotal(f: Fixture, marketId: string, m: LiveModel): Selection[] {
  const line = Math.floor(liveTotalMean(f, m)) + 0.5;
  const pOver = clamp(liveOverProb(f, m, line), 0.03, 0.97);
  return [
    { id: `${marketId}-over`, marketId, side: "over", americanOdds: toAmerican(clampQ(pOver * BOOK_OVERROUND)), line },
    { id: `${marketId}-under`, marketId, side: "under", americanOdds: toAmerican(clampQ((1 - pOver) * BOOK_OVERROUND)), line },
  ];
}

// ---------- markets ----------

function moneylineSelections(seed: string, f: Fixture, marketId: string, nowMs: number): Selection[] {
  const pHome = clamp(normalCdf(f.expectedMargin / LEAGUE_CONFIG[f.league].marginSd), PROB_MIN, PROB_MAX);
  let qHome = pHome * BOOK_OVERROUND;

  // Deterministic drift of up to +/-10 cents (decimal price) on the home side, changing every
  // 6 hours. Frozen at kickoff: drift is measured from min(now, startsAt).
  const bucket = Math.floor(Math.min(nowMs, f.startsAt.getTime()) / ODDS_DRIFT_BUCKET_MS);
  const cents = rngFor(`${seed}|drift|${f.id}|${bucket}`).int(-MAX_DRIFT_CENTS, MAX_DRIFT_CENTS);
  if (cents !== 0) {
    const decimal = Math.max(1.01, 1 / qHome + cents / 100);
    qHome = 1 / decimal;
  }
  // Away side absorbs the change so the overround is preserved.
  const qAway = BOOK_OVERROUND - qHome;

  return [
    { id: `${marketId}-home`, marketId, side: "home", americanOdds: toAmerican(qHome), line: null },
    { id: `${marketId}-away`, marketId, side: "away", americanOdds: toAmerican(qAway), line: null },
  ];
}

function buildMarkets(seed: string, f: Fixture, nowMs: number): Market[] {
  const status = statusAt(f, nowMs);
  const marketStatus: Market["status"] =
    status === "scheduled" ? "open" : status === "final" ? "settled" : "suspended";

  const mlId = `${f.id}-moneyline`;
  const moneyline: Market = {
    id: mlId,
    eventId: f.id,
    type: "moneyline",
    selections: moneylineSelections(seed, f, mlId, nowMs),
    status: marketStatus,
  };

  // Home line is the expected margin rounded to the nearest 0.5, negated (favourite is negative).
  const spreadId = `${f.id}-spread`;
  const homeLine = -(Math.round(f.expectedMargin * 2) / 2) || 0;
  const awayLine = -homeLine || 0;
  const priceRng = rngFor(`${seed}|spreadprice|${f.id}`);
  const price = (): number => {
    const u = priceRng.next();
    return u < 0.1 ? -105 : u < 0.2 ? -115 : -110;
  };
  const spread: Market = {
    id: spreadId,
    eventId: f.id,
    type: "spread",
    selections: [
      { id: `${spreadId}-home`, marketId: spreadId, side: "home", americanOdds: price(), line: homeLine },
      { id: `${spreadId}-away`, marketId: spreadId, side: "away", americanOdds: price(), line: awayLine },
    ],
    status: marketStatus,
  };

  const totalId = `${f.id}-total`;
  const totalLine = Math.floor(f.expectedTotal) + 0.5;
  const total: Market = {
    id: totalId,
    eventId: f.id,
    type: "total",
    selections: [
      { id: `${totalId}-over`, marketId: totalId, side: "over", americanOdds: -110, line: totalLine },
      { id: `${totalId}-under`, marketId: totalId, side: "under", americanOdds: -110, line: totalLine },
    ],
    status: marketStatus,
  };

  if (status === "live") {
    const m = liveModel(seed, f, nowMs);
    const liveStatus: Market["status"] = m.suspended ? "suspended" : "open";
    moneyline.selections = liveMoneyline(seed, f, mlId, m);
    moneyline.status = liveStatus;
    moneyline.live = true;
    total.selections = liveTotal(f, totalId, m);
    total.status = liveStatus;
    total.live = true;
  }

  return [moneyline, spread, total, ...propMarkets(seed, f, marketStatus)];
}


// ---------- players & props ----------

const FIRST_NAMES = [
  "Rex", "Milo", "Jax", "Dex", "Otis", "Finn", "Zane", "Kip", "Rocco", "Tanner", "Blaze", "Cal",
  "Dash", "Ezra", "Gus", "Hank", "Ike", "Jett", "Knox", "Leo", "Mack", "Nash", "Orson", "Pike",
  "Quincy", "Rusty", "Sully", "Tripp", "Vince", "Wade", "Yuri", "Zeke",
] as const;

// 48 surnames: enough for 16 teams x 3 roster slots with no repeats inside a league.
const LAST_NAMES = [
  "Thunderfoot", "Quickstep", "Brightwater", "Stormcrow", "Hollowell", "Ironwood", "Fairweather",
  "Skyhook", "Longstride", "Marblewood", "Nightingale", "Oakenshield", "Pennywhistle", "Quicksilver",
  "Ravenscroft", "Silverton", "Tumbleweed", "Underhill", "Vandermeer", "Wildgoose", "Yarrowby",
  "Zephyrine", "Ashcombe", "Brambleton", "Cinderfell", "Dunmore", "Emberly", "Foxglove", "Greystoke",
  "Highcastle", "Kettleby", "Lightfoot", "Moonshadow", "Northcott", "Pebblebrook", "Redfern",
  "Stonehand", "Thistlewood", "Windermere", "Applegate", "Bellweather", "Crestfall", "Drumlin",
  "Fennimore", "Gallowglass", "Hobbleton", "Juniperson", "Lanternby",
] as const;

interface PropSlot {
  propType: PropType;
  /** typical value for a roster player in this slot */
  mean: number;
  sd: number;
  /** exponent applied to (actual team score / expected team score) when simulating the final stat */
  scoreElasticity: number;
  /** final-stat spread as a fraction of the expected stat (NBA) or an absolute (NFL) */
  noiseSd: number;
}

const ROSTER_SLOTS: Record<League, readonly PropSlot[]> = {
  NBA: [
    { propType: "points", mean: 26, sd: 2.5, scoreElasticity: 1, noiseSd: 7 },
    { propType: "points", mean: 19, sd: 2, scoreElasticity: 1, noiseSd: 5.5 },
    { propType: "points", mean: 14, sd: 1.5, scoreElasticity: 1, noiseSd: 4.5 },
  ],
  NFL: [
    { propType: "pass_yds", mean: 255, sd: 22, scoreElasticity: 0.6, noiseSd: 55 },
    { propType: "rush_yds", mean: 72, sd: 14, scoreElasticity: 0.5, noiseSd: 26 },
  ],
};

interface Player {
  name: string;
  team: "home" | "away";
  propType: PropType;
  /** expected final stat before game-script adjustment */
  expected: number;
  slot: PropSlot;
}

/** The notable players of one team; fictional names, stable for (seed, league, team). */
function rosterFor(seed: string, league: League, teamIdx: number, team: "home" | "away", teamExpScore: number): Player[] {
  const lastOrder = shuffled(rngFor(`${seed}|surnames|${league}`), LAST_NAMES.length);
  const cfg = LEAGUE_CONFIG[league];
  const scoreScale = teamExpScore / (cfg.baseTotal / 2);
  return ROSTER_SLOTS[league].map((slot, i) => {
    const rng = rngFor(`${seed}|player|${league}|${teamIdx}|${i}`);
    const first = FIRST_NAMES[rng.int(0, FIRST_NAMES.length - 1)]!;
    const last = LAST_NAMES[lastOrder[teamIdx * 3 + i]!]!;
    const base = clamp(rng.normal(slot.mean, slot.sd), slot.mean - 2 * slot.sd, slot.mean + 2 * slot.sd);
    return {
      name: `${first} ${last}`,
      team,
      propType: slot.propType,
      expected: base * Math.pow(scoreScale, slot.scoreElasticity),
      slot,
    };
  });
}

function playersFor(seed: string, f: Fixture): Player[] {
  const homeExp = (f.expectedTotal + f.expectedMargin) / 2;
  const awayExp = (f.expectedTotal - f.expectedMargin) / 2;
  return [
    ...rosterFor(seed, f.league, f.awayIdx, "away", awayExp),
    ...rosterFor(seed, f.league, f.homeIdx, "home", homeExp),
  ];
}

/** Final stats track the team's scoring: a blowout or shootout lifts its players' numbers. */
function finalPlayerStats(seed: string, f: Fixture, score: { homeScore: number; awayScore: number }): PlayerStatLine[] {
  const homeExp = (f.expectedTotal + f.expectedMargin) / 2;
  const awayExp = (f.expectedTotal - f.expectedMargin) / 2;
  const players = playersFor(seed, f);
  const values = players.map((p) => {
    const exp = p.team === "home" ? homeExp : awayExp;
    const actual = p.team === "home" ? score.homeScore : score.awayScore;
    const ratio = clamp(actual / Math.max(exp, 1), 0.5, 1.6);
    const mean = p.expected * Math.pow(ratio, p.slot.scoreElasticity);
    const noise = rngFor(`${seed}|stat|${f.id}|${p.name}`).normal(0, p.slot.noiseSd);
    return Math.max(0, Math.round(mean + noise));
  });
  if (f.league === "NBA") {
    // Teammates cannot score more than their team did: scale down proportionally if they would.
    for (const team of ["home", "away"] as const) {
      const idx = players.map((p, i) => (p.team === team ? i : -1)).filter((i) => i >= 0);
      const cap = team === "home" ? score.homeScore : score.awayScore;
      const sum = idx.reduce((t, i) => t + values[i]!, 0);
      if (sum > cap) for (const i of idx) values[i] = Math.floor((values[i]! * cap) / sum);
    }
  }
  return players.map((p, i) => ({ playerName: p.name, team: p.team, stats: { [p.propType]: values[i]! } }));
}

function propMarkets(seed: string, f: Fixture, marketStatus: Market["status"]): Market[] {
  return playersFor(seed, f).map((p) => {
    const slug = p.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const id = `${f.id}-prop-${p.propType}-${slug}`;
    const line = Math.floor(p.expected) + 0.5;
    const u = rngFor(`${seed}|propprice|${id}`).next();
    const [over, under] = u < 1 / 3 ? [-110, -110] : u < 2 / 3 ? [-115, -105] : [-105, -115];
    return {
      id,
      eventId: f.id,
      type: "player_prop" as const,
      propType: p.propType,
      playerName: p.name,
      playerTeam: p.team,
      selections: [
        { id: `${id}-over`, marketId: id, side: "over" as const, americanOdds: over, line },
        { id: `${id}-under`, marketId: id, side: "under" as const, americanOdds: under, line },
      ],
      status: marketStatus,
    };
  });
}

// ---------- leg probabilities (close bet) ----------

/** Fair win probability of a leg at its own line, from the model; null when it cannot be priced. */
function modelLegProbability(seed: string, f: Fixture, leg: LegProbabilityQuery, nowMs: number): number | null {
  const cfg = LEAGUE_CONFIG[f.league];
  const status = statusAt(f, nowMs);
  if (status === "final" || status === "cancelled") return null;
  const line = leg.line ?? 0;
  if (status === "live") {
    const m = liveModel(seed, f, nowMs);
    switch (leg.marketType) {
      case "moneyline":
        return leg.side === "home" ? liveHomeWinProb(f, m) : 1 - liveHomeWinProb(f, m);
      case "spread":
        return liveSpreadProb(f, m, leg.side === "home" ? "home" : "away", line);
      case "total": {
        const over = liveOverProb(f, m, line);
        return leg.side === "over" ? over : 1 - over;
      }
      default:
        return null; // player props are not priced in play
    }
  }
  switch (leg.marketType) {
    case "moneyline": {
      const p = normalCdf(f.expectedMargin / cfg.marginSd);
      return leg.side === "home" ? p : 1 - p;
    }
    case "spread":
      return normalCdf(((leg.side === "home" ? f.expectedMargin : -f.expectedMargin) + line) / cfg.marginSd);
    case "total": {
      const over = 1 - normalCdf((line - f.expectedTotal) / cfg.totalSd);
      return leg.side === "over" ? over : 1 - over;
    }
    case "player_prop": {
      const player = playersFor(seed, f).find((p) => p.name === leg.playerName && p.propType === leg.propType);
      if (!player) return null;
      const over = 1 - normalCdf((line - player.expected) / player.slot.noiseSd);
      return leg.side === "over" ? over : 1 - over;
    }
  }
}

function legFairProbability(seed: string, leg: LegProbabilityQuery, nowMs: number): number | null {
  const f = findFixture(seed, leg.eventId);
  if (!f) return null;
  if (statusAt(f, nowMs) === "scheduled") {
    // Pregame: use the posted market (no-vig) whenever the leg's line is still on the board.
    for (const m of buildMarkets(seed, f, nowMs)) {
      const idx = m.selections.findIndex((s) => s.id === leg.selectionId);
      if (idx >= 0 && m.selections[idx]!.line === leg.line)
        return noVigProbabilities(m.selections.map((s) => s.americanOdds))[idx]!;
    }
  }
  return modelLegProbability(seed, f, leg, nowMs);
}

// ---------- futures: most wins in a book month ----------

interface TeamMonth {
  wins: number;
  diff: number;
  /** win probability of each game still to be decided */
  pending: number[];
}

function monthFixtures(seed: string, league: League, periodKey: string): Fixture[] {
  const { start, end } = seasonBounds(periodKey);
  const out: Fixture[] = [];
  for (let day = dayStartMs(start.getTime()) - DAY_MS; day <= end.getTime() + DAY_MS; day += DAY_MS)
    for (const f of fixturesForDay(seed, league, day)) {
      const t = f.startsAt.getTime();
      if (t >= start.getTime() && t < end.getTime()) out.push(f);
    }
  return out;
}

function monthStandings(seed: string, league: League, periodKey: string, nowMs: number): { teams: TeamMonth[]; complete: boolean } {
  const names = TEAM_NAMES[league];
  const cfg = LEAGUE_CONFIG[league];
  const teams: TeamMonth[] = names.map(() => ({ wins: 0, diff: 0, pending: [] }));
  let complete = true;
  for (const f of monthFixtures(seed, league, periodKey)) {
    const status = statusAt(f, nowMs);
    if (status === "cancelled") continue;
    if (status === "final") {
      const s = finalScore(seed, f);
      teams[f.homeIdx]!.diff += s.homeScore - s.awayScore;
      teams[f.awayIdx]!.diff += s.awayScore - s.homeScore;
      if (s.homeScore > s.awayScore) teams[f.homeIdx]!.wins++;
      else if (s.awayScore > s.homeScore) teams[f.awayIdx]!.wins++;
      continue;
    }
    complete = false;
    const pHome = clamp(normalCdf(f.expectedMargin / cfg.marginSd), PROB_MIN, PROB_MAX);
    teams[f.homeIdx]!.pending.push(pHome);
    teams[f.awayIdx]!.pending.push(1 - pHome);
  }
  return { teams, complete };
}

/** Distribution of the extra wins from independent games (Poisson binomial), index = extra wins. */
function winsPmf(pending: number[]): number[] {
  let pmf = [1];
  for (const p of pending) {
    const next = new Array<number>(pmf.length + 1).fill(0);
    for (let k = 0; k < pmf.length; k++) {
      next[k] = next[k]! + pmf[k]! * (1 - p);
      next[k + 1] = next[k + 1]! + pmf[k]! * p;
    }
    pmf = next;
  }
  return pmf;
}

/**
 * Probability each team finishes the month with the most wins. Independent per-team win totals
 * (a standard approximation); a team tied at the top counts half toward each rival it ties, and the
 * result is normalised. Ties in the real result are broken by point differential (see futuresWinner).
 */
function mostWinsProbabilities(teams: TeamMonth[]): number[] {
  const maxWins = Math.max(...teams.map((t) => t.wins + t.pending.length));
  const pmfs = teams.map((t) => {
    const extra = winsPmf(t.pending);
    const pmf = new Array<number>(maxWins + 2).fill(0);
    extra.forEach((p, k) => (pmf[t.wins + k] = (pmf[t.wins + k] ?? 0) + p));
    return pmf;
  });
  const cdf = pmfs.map((pmf) => {
    let acc = 0;
    return pmf.map((p) => (acc += p));
  });
  const raw = pmfs.map((pmf, i) => {
    let total = 0;
    for (let k = 0; k <= maxWins; k++) {
      if (pmf[k] === 0) continue;
      let beat = 1;
      for (let j = 0; j < pmfs.length; j++) if (j !== i) beat *= (k > 0 ? cdf[j]![k - 1]! : 0) + 0.5 * pmfs[j]![k]!;
      total += pmf[k]! * beat;
    }
    return total;
  });
  const sum = raw.reduce((a, b) => a + b, 0) || 1;
  return raw.map((r) => r / sum);
}

function futuresWinner(league: League, teams: TeamMonth[]): string {
  const names = TEAM_NAMES[league];
  const order = teams.map((t, i) => i).sort((a, b) => teams[b]!.wins - teams[a]!.wins || teams[b]!.diff - teams[a]!.diff || names[a]!.localeCompare(names[b]!));
  return names[order[0]!]!;
}

function futuresMarket(seed: string, league: League, periodKey: string, nowMs: number): FuturesMarketSnapshot {
  const id = futuresMarketId(league, periodKey);
  const names = TEAM_NAMES[league];
  const { teams } = monthStandings(seed, league, periodKey, nowMs);
  const probs = mostWinsProbabilities(teams);
  return {
    id,
    league,
    periodKey,
    title: futuresTitle(league),
    selections: names.map((team, i) => ({
      id: futuresSelectionId(id, team),
      team,
      americanOdds: toAmerican(clamp(Math.max(FUTURES_MIN_PROB, probs[i]!) * FUTURES_OVERROUND, 0.01, 0.97)),
    })),
  };
}

function parseFuturesId(id: string): { league: League; periodKey: string } | null {
  const m = /^fut-(nba|nfl)-wins-(\d{4}-\d{2})$/.exec(id);
  if (!m) return null;
  return { league: m[1] === "nba" ? "NBA" : "NFL", periodKey: m[2]! };
}

// ---------- provider ----------

export class SimulatedOddsProvider implements OddsProvider {
  private readonly seed: string;

  constructor(opts: { seed?: string } = {}) {
    this.seed = opts.seed ?? "default";
  }

  async listEvents(opts: { from: Date; to: Date; now: Date }): Promise<ProviderSnapshot[]> {
    const fromMs = opts.from.getTime();
    const toMs = opts.to.getTime();
    const nowMs = opts.now.getTime();
    if (!(toMs > fromMs)) return [];

    const snapshots: ProviderSnapshot[] = [];
    // Games start on a UTC day, so scan one day either side of the window.
    const lastDay = dayStartMs(toMs);
    for (let day = dayStartMs(fromMs) - DAY_MS; day <= lastDay + DAY_MS; day += DAY_MS) {
      for (const league of LEAGUES) {
        for (const f of fixturesForDay(this.seed, league, day)) {
          const t = f.startsAt.getTime();
          if (t < fromMs || t >= toMs) continue;
          snapshots.push({
            event: toSportEvent(this.seed, f, nowMs),
            markets: buildMarkets(this.seed, f, nowMs),
          });
        }
      }
    }
    snapshots.sort(
      (a, b) =>
        a.event.startsAt.getTime() - b.event.startsAt.getTime() || a.event.id.localeCompare(b.event.id),
    );
    return snapshots;
  }

  async getEvents(ids: string[], now: Date): Promise<SportEvent[]> {
    const nowMs = now.getTime();
    const events: SportEvent[] = [];
    for (const id of ids) {
      const f = findFixture(this.seed, id);
      if (f) events.push(toSportEvent(this.seed, f, nowMs));
    }
    return events;
  }

  async getSnapshots(ids: string[], now: Date): Promise<ProviderSnapshot[]> {
    const nowMs = now.getTime();
    const out: ProviderSnapshot[] = [];
    for (const id of ids) {
      const f = findFixture(this.seed, id);
      if (f) out.push({ event: toSportEvent(this.seed, f, nowMs), markets: buildMarkets(this.seed, f, nowMs) });
    }
    return out;
  }

  async legFairProbability(leg: LegProbabilityQuery, now: Date): Promise<number | null> {
    return legFairProbability(this.seed, leg, now.getTime());
  }

  async listFutures(now: Date): Promise<FuturesMarketSnapshot[]> {
    const nowMs = now.getTime();
    const thisMonth = seasonIdFor(now);
    const nextMonth = seasonIdFor(seasonBounds(thisMonth).end);
    const out: FuturesMarketSnapshot[] = [];
    for (const periodKey of [thisMonth, nextMonth])
      for (const league of LEAGUES) out.push(futuresMarket(this.seed, league, periodKey, nowMs));
    return out;
  }

  async getFuturesResults(marketIds: string[], now: Date): Promise<FuturesResult[]> {
    const out: FuturesResult[] = [];
    for (const marketId of marketIds) {
      const parsed = parseFuturesId(marketId);
      if (!parsed) continue;
      const { teams, complete } = monthStandings(this.seed, parsed.league, parsed.periodKey, now.getTime());
      const over = now.getTime() >= seasonBounds(parsed.periodKey).end.getTime();
      const done = complete && over;
      out.push({ marketId, complete: done, winnerTeam: done ? futuresWinner(parsed.league, teams) : null });
    }
    return out;
  }
}
