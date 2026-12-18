// Advanced bet types: same-game parlays, teasers, round robins, futures, live bets and "Close bet".
// See docs/adr/0008-advanced-bet-types.md. Every function takes untrusted input, re-parses it with zod
// and re-derives anything that matters (prices, lines, values) on the server.
import {
  LIVE_MARKET_TYPES,
  MIN_STAKE,
  TEASER_PAYOUT_AMERICAN,
  closeValue,
  combinations,
  dayIdFor,
  futuresPayout,
  gradeLeg,
  isLiveQuoteFresh,
  isTeaserMarket,
  noVigProbabilities,
  potentialPayout,
  priceSgp,
  roundRobinShapeError,
  seasonIdFor,
  sgpPayout,
  teaserLine,
  teaserPayout,
  validateSlip,
  type BetLegInput,
  type League,
  type LegResult,
  type SgpLeg,
  type SlipError,
  type SportEvent,
} from "@alg/core";
import {
  InsufficientBalanceError,
  closeBet,
  getBetWithLegs,
  getContest,
  getFuturesSelection,
  getWalletForDay,
  listBetGroupsForUser,
  listFuturesMarkets,
  placeBet,
  placeBetGroup,
  placeFutureBet,
  schema,
  upsertEventsWithMarkets,
  type Db,
} from "@alg/db";
import type { OddsProvider, ProviderSnapshot } from "@alg/odds";
import { eq } from "drizzle-orm";
import {
  closeBetSchema,
  futureBetSchema,
  liveSlipSchema,
  roundRobinSchema,
  sgpSlipSchema,
  teaserSlipSchema,
} from "../lib/schemas";
import { betPlacementRefusal } from "./health-services";
import { failSlip, failWith, loadSlipContext, resolveBetWallet, type SlipContextEntry } from "./services";
import type { Market } from "@alg/core";

// ---------------------------------------------------------------------------
// Shared
// ---------------------------------------------------------------------------

export type AdvancedFailure = { ok: false; errors: SlipError[]; message: string; code?: string };

export type PlaceAdvancedResult =
  | {
      ok: true;
      /** the bet (first bet for a round robin) */
      betId: string;
      /** every bet created (round robin: one per parlay) */
      betIds: string[];
      /** round robin group id, else null */
      groupId: string | null;
      /** stake per bet, total stake debited, and total possible return of the placed bet(s) */
      stake: number;
      totalStake: number;
      potentialPayout: number;
      balance: number;
    }
  | AdvancedFailure;

const fail = (errors: SlipError[]): AdvancedFailure => failSlip(errors) as AdvancedFailure;
const failCode = (code: string, message: string): AdvancedFailure => failWith(code, message) as AdvancedFailure;
const invalidInput = (): AdvancedFailure => failCode("invalid_input", "Invalid bet slip.");
const insufficient = (): AdvancedFailure => fail([{ code: "insufficient_balance", message: "Stake exceeds your balance." }]);

/** No-vig probability of a leg's selection within its own market. */
function legProb(markets: Map<string, Market>, ctx: SlipContextEntry, selectionId: string): number {
  const siblings = markets.get(ctx.market.id)!.selections;
  const probs = noVigProbabilities(siblings.map((s) => s.americanOdds));
  return probs[siblings.findIndex((s) => s.id === selectionId)]!;
}

// ---------------------------------------------------------------------------
// Same-game parlays
// ---------------------------------------------------------------------------

/** Price preview for a same-game parlay (no wallet involved); used by the slip before placing. */
export type SgpQuote =
  | { ok: true; decimal: number; baseDecimal: number; adjustment: number; jointProb: number; payoutPer100: number }
  | AdvancedFailure;

async function buildSgp(db: Db, legsReq: { selectionId: string; eventId: string; americanOdds: number; line: number | null }[], now: Date) {
  const loaded = await loadSlipContext(db, legsReq);
  if (!loaded.ok) return { ok: false as const, error: fail(loaded.errors) };
  const { contexts, ctxById, markets, events, legs } = loaded;
  // Structural/market checks (open, line/odds unchanged, started) with the same-event rule lifted.
  const validation = validateSlip({ mode: "sgp", stake: Number.MAX_SAFE_INTEGER, balance: Number.MAX_SAFE_INTEGER, legs, now, events, markets });
  if (!validation.ok) return { ok: false as const, error: fail(validation.errors) };
  const league = contexts[0]!.event.league;
  const sgpLegs: SgpLeg[] = legs.map((l) => {
    const ctx = ctxById.get(l.selectionId)!;
    return {
      selectionId: l.selectionId,
      marketId: ctx.market.id,
      eventId: l.eventId,
      marketType: l.marketType,
      side: l.side,
      line: l.line,
      americanOdds: l.americanOdds,
      probNoVig: legProb(markets, ctx, l.selectionId),
      propType: l.propType,
      playerName: l.playerName,
      playerTeam: ctx.market.playerTeam,
    };
  });
  const priced = priceSgp(sgpLegs, league);
  if (!priced.ok) {
    return {
      ok: false as const,
      error: fail(priced.issues.map((i) => ({ code: i.code, message: i.message }) as SlipError)),
    };
  }
  return { ok: true as const, loaded, legs, sgpLegs, price: priced.price };
}

export async function quoteSgp(db: Db, input: unknown, now: Date): Promise<SgpQuote> {
  const parsed = sgpSlipSchema.safeParse(input);
  if (!parsed.success) return invalidInput();
  const built = await buildSgp(db, parsed.data.legs, now);
  if (!built.ok) return built.error;
  const { price } = built;
  return {
    ok: true,
    decimal: price.decimal,
    baseDecimal: price.baseDecimal,
    adjustment: price.adjustment,
    jointProb: price.jointProb,
    payoutPer100: Math.floor(100 * price.decimal),
  };
}

/** Places a same-game parlay: 2 to 6 legs on one game, correlation-adjusted price locked at placement. */
export async function placeSgpForUser(db: Db, userId: string, input: unknown, now: Date): Promise<PlaceAdvancedResult> {
  const parsed = sgpSlipSchema.safeParse(input);
  if (!parsed.success) return invalidInput();
  const { stake, legs: legsReq, contestId = null } = parsed.data;
  const refusal = await betPlacementRefusal(db, userId, now);
  if (refusal) return failCode(refusal.code, refusal.message);
  const built = await buildSgp(db, legsReq, now);
  if (!built.ok) return built.error;
  const { loaded, legs, price } = built;
  const walletRes = await resolveBetWallet(db, userId, contestId, loaded.contexts, now);
  if (!walletRes.ok) return walletRes.result as AdvancedFailure;
  const wallet = walletRes.wallet;
  if (stake < MIN_STAKE) return fail([{ code: "stake_too_low", message: `Minimum stake is ${MIN_STAKE} coins.`, min: MIN_STAKE }]);
  if (stake > wallet.balance) return insufficient();

  const payout = sgpPayout(stake, price);
  try {
    const bet = await placeBet(db, {
      userId,
      seasonId: seasonIdFor(now),
      dayId: dayIdFor(now),
      placedAt: now,
      contestId,
      stake,
      potentialPayout: payout,
      kind: "sgp",
      legs: legs.map((l) => ({ ...l, impliedProbNoVig: legProb(loaded.markets, loaded.ctxById.get(l.selectionId)!, l.selectionId) })),
    });
    return { ok: true, betId: bet.id, betIds: [bet.id], groupId: null, stake, totalStake: stake, potentialPayout: payout, balance: wallet.balance - stake };
  } catch (e) {
    if (e instanceof InsufficientBalanceError) return insufficient();
    throw e;
  }
}

// ---------------------------------------------------------------------------
// Teasers
// ---------------------------------------------------------------------------

export type TeaserQuote =
  | {
      ok: true;
      league: League;
      legs: { selectionId: string; originalLine: number; teasedLine: number }[];
      americanOdds: number;
      payoutPer100: number;
    }
  | AdvancedFailure;

async function buildTeaser(db: Db, legsReq: { selectionId: string; eventId: string; americanOdds: number; line: number | null }[], now: Date) {
  const loaded = await loadSlipContext(db, legsReq);
  if (!loaded.ok) return { ok: false as const, error: fail(loaded.errors) };
  const { contexts, markets, events, legs } = loaded;
  const validation = validateSlip({ stake: Number.MAX_SAFE_INTEGER, balance: Number.MAX_SAFE_INTEGER, legs, now, events, markets });
  if (!validation.ok) return { ok: false as const, error: fail(validation.errors) };
  if (legs.some((l) => !isTeaserMarket(l.marketType)))
    return { ok: false as const, error: fail([{ code: "teaser_invalid", message: "Teasers can only include spreads and totals." }]) };
  const league = contexts[0]!.event.league;
  if (contexts.some((c) => c.event.league !== league))
    return { ok: false as const, error: fail([{ code: "teaser_invalid", message: "All teaser legs must be in the same league." }]) };
  return { ok: true as const, loaded, legs, league };
}

/** Teased lines and the fixed payout for the legs on the slip. */
export async function quoteTeaser(db: Db, input: unknown, now: Date): Promise<TeaserQuote> {
  const parsed = teaserSlipSchema.safeParse(input);
  if (!parsed.success) return invalidInput();
  const built = await buildTeaser(db, parsed.data.legs, now);
  if (!built.ok) return built.error;
  const { legs, league } = built;
  const a = TEASER_PAYOUT_AMERICAN[league][legs.length]!;
  return {
    ok: true,
    league,
    legs: legs.map((l) => ({ selectionId: l.selectionId, originalLine: l.line!, teasedLine: teaserLine(l, league) })),
    americanOdds: a,
    payoutPer100: teaserPayout(100, league, legs.length),
  };
}

/**
 * Places a teaser. The client sends each leg at its current line and odds (so stale boards are rejected as
 * usual); the server stores the moved line, and the bet pays the fixed table for the number of legs that win.
 */
export async function placeTeaserForUser(db: Db, userId: string, input: unknown, now: Date): Promise<PlaceAdvancedResult> {
  const parsed = teaserSlipSchema.safeParse(input);
  if (!parsed.success) return invalidInput();
  const { stake, legs: legsReq, contestId = null } = parsed.data;
  const refusal = await betPlacementRefusal(db, userId, now);
  if (refusal) return failCode(refusal.code, refusal.message);
  const built = await buildTeaser(db, legsReq, now);
  if (!built.ok) return built.error;
  const { loaded, legs, league } = built;
  const walletRes = await resolveBetWallet(db, userId, contestId, loaded.contexts, now);
  if (!walletRes.ok) return walletRes.result as AdvancedFailure;
  const wallet = walletRes.wallet;
  if (stake < MIN_STAKE) return fail([{ code: "stake_too_low", message: `Minimum stake is ${MIN_STAKE} coins.`, min: MIN_STAKE }]);
  if (stake > wallet.balance) return insufficient();

  const payout = teaserPayout(stake, league, legs.length);
  try {
    const bet = await placeBet(db, {
      userId,
      seasonId: seasonIdFor(now),
      dayId: dayIdFor(now),
      placedAt: now,
      contestId,
      stake,
      potentialPayout: payout,
      kind: "teaser",
      legs: legs.map((l) => ({
        ...l,
        line: teaserLine(l, league),
        impliedProbNoVig: legProb(loaded.markets, loaded.ctxById.get(l.selectionId)!, l.selectionId),
      })),
    });
    return { ok: true, betId: bet.id, betIds: [bet.id], groupId: null, stake, totalStake: stake, potentialPayout: payout, balance: wallet.balance - stake };
  } catch (e) {
    if (e instanceof InsufficientBalanceError) return insufficient();
    throw e;
  }
}

// ---------------------------------------------------------------------------
// Round robins
// ---------------------------------------------------------------------------

/** Places every k-leg parlay of N selections at `stakePerBet` each, atomically; settled independently. */
export async function placeRoundRobinForUser(db: Db, userId: string, input: unknown, now: Date): Promise<PlaceAdvancedResult> {
  const parsed = roundRobinSchema.safeParse(input);
  if (!parsed.success) return invalidInput();
  const { stakePerBet, legsPerParlay: k, legs: legsReq, contestId = null } = parsed.data;
  const refusal = await betPlacementRefusal(db, userId, now);
  if (refusal) return failCode(refusal.code, refusal.message);
  const shapeError = roundRobinShapeError(legsReq.length, k);
  if (shapeError) return fail([{ code: "round_robin_invalid", message: shapeError }]);

  const loaded = await loadSlipContext(db, legsReq);
  if (!loaded.ok) return fail(loaded.errors);
  const { contexts, ctxById, markets, events, legs } = loaded;
  const combos = combinations(legs.length, k);
  const total = stakePerBet * combos.length;

  const walletRes = await resolveBetWallet(db, userId, contestId, contexts, now);
  if (!walletRes.ok) return walletRes.result as AdvancedFailure;
  const wallet = walletRes.wallet;
  // Validates the union as one parlay (distinct events, open markets, unchanged prices, balance for the total).
  const validation = validateSlip({ stake: total, balance: wallet.balance, legs, now, events, markets });
  if (!validation.ok) return fail(validation.errors);
  if (stakePerBet < MIN_STAKE) return fail([{ code: "stake_too_low", message: `Minimum stake is ${MIN_STAKE} coins per parlay.`, min: MIN_STAKE }]);

  const dbLegs = legs.map((l) => ({ ...l, impliedProbNoVig: legProb(markets, ctxById.get(l.selectionId)!, l.selectionId) }));
  const betsIn = combos.map((idx) => {
    const comboLegs = idx.map((i) => dbLegs[i]!);
    return { legs: comboLegs, potentialPayout: potentialPayout(stakePerBet, comboLegs) };
  });
  try {
    const res = await placeBetGroup(db, {
      userId,
      seasonId: seasonIdFor(now),
      dayId: dayIdFor(now),
      placedAt: now,
      contestId,
      selectionCount: legs.length,
      legsPerParlay: k,
      stakePerBet,
      bets: betsIn,
    });
    return {
      ok: true,
      betId: res.bets[0]!.id,
      betIds: res.bets.map((b) => b.id),
      groupId: res.groupId,
      stake: stakePerBet,
      totalStake: total,
      potentialPayout: betsIn.reduce((s, b) => s + b.potentialPayout, 0),
      balance: wallet.balance - total,
    };
  } catch (e) {
    if (e instanceof InsufficientBalanceError) return insufficient();
    throw e;
  }
}

export { listBetGroupsForUser };

// ---------------------------------------------------------------------------
// Live betting
// ---------------------------------------------------------------------------

/** Events in play right now with their live state and live-priced markets. `quotedAt` stamps the quote. */
export async function listLiveBoard(provider: OddsProvider, now: Date): Promise<{ quotedAt: number; events: ProviderSnapshot[] }> {
  const recent = await provider.listEvents({ from: new Date(now.getTime() - 6 * 3_600_000), to: new Date(now.getTime() + 1), now });
  return { quotedAt: now.getTime(), events: recent.filter((s) => s.event.status === "live") };
}

/**
 * Places a live single. The client sends the price it saw and when it saw it. The server re-derives the
 * price at `now` from the provider and accepts only if the quote is at most LIVE_MAX_QUOTE_AGE_MS old and
 * the price and line are identical; otherwise it returns `quote_stale` / `odds_changed` / `line_changed`
 * with the current price. Live bets are singles on the moneyline or total (spreads and props stay shut in play).
 */
export async function placeLiveBetForUser(db: Db, provider: OddsProvider, userId: string, input: unknown, now: Date): Promise<PlaceAdvancedResult> {
  const parsed = liveSlipSchema.safeParse(input);
  if (!parsed.success) return invalidInput();
  const { stake, legs: legsReq, quotedAt, contestId = null } = parsed.data;
  const refusal = await betPlacementRefusal(db, userId, now);
  if (refusal) return failCode(refusal.code, refusal.message);
  if (!isLiveQuoteFresh(quotedAt, now.getTime()))
    return fail([{ code: "quote_stale", message: "That price is out of date. Review the current price and try again." }]);

  const leg = legsReq[0]!;
  // Ground truth for the leg's event at `now`: refresh the stored event/markets from the provider.
  const [snap] = await provider.getSnapshots([leg.eventId], now);
  if (!snap) return fail([{ code: "event_not_found", message: "Event not found.", eventId: leg.eventId }]);
  if (snap.event.status !== "live") return fail([{ code: "not_live", message: "That game is not in play." }]);
  await upsertEventsWithMarkets(db, [snap]);

  const loaded = await loadSlipContext(db, legsReq);
  if (!loaded.ok) return fail(loaded.errors);
  const { contexts, ctxById, markets, events, legs } = loaded;
  const ctx = ctxById.get(leg.selectionId);
  if (ctx && !(ctx.market.live && LIVE_MARKET_TYPES.includes(ctx.market.type)))
    return fail([{ code: "not_live", message: "That market is not open in play." }]);

  const walletRes = await resolveBetWallet(db, userId, contestId, contexts, now);
  if (!walletRes.ok) return walletRes.result as AdvancedFailure;
  const wallet = walletRes.wallet;
  // validateSlip in live mode: event must be live; market open; price and line identical to the re-derived ones.
  const validation = validateSlip({ live: true, stake, balance: wallet.balance, legs, now, events, markets });
  if (!validation.ok) return fail(validation.errors);

  const dbLegs = legs.map((l) => ({ ...l, impliedProbNoVig: legProb(markets, ctxById.get(l.selectionId)!, l.selectionId) }));
  const payout = potentialPayout(stake, legs);
  try {
    const bet = await placeBet(db, {
      userId,
      seasonId: seasonIdFor(now),
      dayId: dayIdFor(now),
      placedAt: now,
      contestId,
      stake,
      potentialPayout: payout,
      isLive: true,
      legs: dbLegs,
    });
    return { ok: true, betId: bet.id, betIds: [bet.id], groupId: null, stake, totalStake: stake, potentialPayout: payout, balance: wallet.balance - stake };
  } catch (e) {
    if (e instanceof InsufficientBalanceError) return insufficient();
    throw e;
  }
}

// ---------------------------------------------------------------------------
// Futures
// ---------------------------------------------------------------------------

export { listFuturesMarkets };

/** Places a futures bet from the season wallet. Futures cannot be combined with other bets. */
export async function placeFutureForUser(db: Db, userId: string, input: unknown, now: Date): Promise<PlaceAdvancedResult> {
  const parsed = futureBetSchema.safeParse(input);
  if (!parsed.success) return invalidInput();
  const { selectionId, americanOdds, stake } = parsed.data;
  const refusal = await betPlacementRefusal(db, userId, now);
  if (refusal) return failCode(refusal.code, refusal.message);
  const found = await getFuturesSelection(db, selectionId);
  if (!found) return fail([{ code: "selection_not_found", message: "Selection not found.", selectionId }]);
  const { selection, market } = found;
  if (market.status !== "open" || now.getTime() >= market.closesAt.getTime())
    return fail([{ code: "market_unavailable", message: "Betting on this market has closed.", selectionId }]);
  if (selection.americanOdds !== americanOdds)
    return fail([{ code: "odds_changed", message: "The odds have changed.", selectionId, currentOdds: selection.americanOdds, currentLine: null }]);
  if (stake < MIN_STAKE) return fail([{ code: "stake_too_low", message: `Minimum stake is ${MIN_STAKE} coins.`, min: MIN_STAKE }]);

  const seasonId = seasonIdFor(now);
  const dayId = dayIdFor(now);
  const wallet = await getWalletForDay(db, userId, seasonId, dayId);
  if (stake > wallet.balance) return insufficient();
  const payout = futuresPayout(stake, americanOdds);
  try {
    const bet = await placeFutureBet(db, { userId, seasonId, dayId, selectionId, stake, potentialPayout: payout, placedAt: now });
    return { ok: true, betId: bet.id, betIds: [bet.id], groupId: null, stake, totalStake: stake, potentialPayout: payout, balance: wallet.balance - stake };
  } catch (e) {
    if (e instanceof InsufficientBalanceError) return insufficient();
    throw e;
  }
}

// ---------------------------------------------------------------------------
// Close bet
// ---------------------------------------------------------------------------

export type CloseQuoteResult =
  | { ok: true; betId: string; value: number; fairValue: number; stake: number; potentialPayout: number; quotedAt: number }
  | { ok: false; code: CloseBetErrorCode; message: string; value?: number };

export type CloseBetErrorCode =
  | "invalid_input"
  | "not_found"
  | "not_open"
  | "not_closable"
  | "contest_ended"
  | "leg_lost"
  | "not_priced"
  | "all_decided"
  | "value_too_low"
  | "value_changed";

const CLOSE_MESSAGES: Record<"leg_lost" | "not_priced" | "all_decided" | "value_too_low", string> = {
  leg_lost: "A leg has already lost, so this bet can't be closed.",
  not_priced: "One of the remaining legs can't be priced right now.",
  all_decided: "Every leg is decided; this bet will settle on its own.",
  value_too_low: "This bet is worth less than one coin right now.",
};

/** What closing the bet would pay right now (stake included), re-derived from current prices. */
export async function quoteCloseBet(db: Db, provider: OddsProvider, userId: string, betId: string, now: Date): Promise<CloseQuoteResult> {
  const bet = await getBetWithLegs(db, betId);
  if (!bet || bet.userId !== userId) return { ok: false, code: "not_found", message: "Bet not found." };
  if (bet.status !== "open") return { ok: false, code: "not_open", message: "This bet is already settled or closed." };
  if (bet.kind !== "standard") return { ok: false, code: "not_closable", message: "Only singles and regular parlays can be closed early." };
  if (bet.contestId) {
    const contest = await getContest(db, bet.contestId);
    if (!contest || (contest.status !== "open" && contest.status !== "live") || now.getTime() >= contest.endsAt.getTime())
      return { ok: false, code: "contest_ended", message: "This contest has ended." };
  }

  const eventIds = [...new Set(bet.legs.map((l) => l.eventId))];
  const snaps = await provider.getSnapshots(eventIds, now);
  const eventById = new Map<string, SportEvent>(snaps.map((s) => [s.event.id, s.event]));
  const legs: { americanOdds: number; result: LegResult | null; fairProb: number | null }[] = [];
  for (const l of bet.legs) {
    const input: BetLegInput = {
      selectionId: l.selectionId,
      eventId: l.eventId,
      marketType: l.marketType,
      side: l.side,
      americanOdds: l.americanOdds,
      line: l.line,
      propType: l.propType,
      playerName: l.playerName,
    };
    const event = eventById.get(l.eventId);
    const result = event ? gradeLeg(input, event) : null;
    const fairProb =
      result === null
        ? await provider.legFairProbability(
            { eventId: l.eventId, selectionId: l.selectionId, marketType: l.marketType, side: l.side, line: l.line, propType: l.propType, playerName: l.playerName },
            now,
          )
        : null;
    legs.push({ americanOdds: l.americanOdds, result, fairProb });
  }
  const q = closeValue(bet.stake, legs);
  if (!q.ok) return { ok: false, code: q.reason, message: CLOSE_MESSAGES[q.reason] };
  return { ok: true, betId, value: q.value, fairValue: q.fairValue, stake: bet.stake, potentialPayout: bet.potentialPayout, quotedAt: now.getTime() };
}

export type CloseBetResult =
  | { ok: true; betId: string; payout: number; profit: number; balance: number }
  | { ok: false; code: CloseBetErrorCode; message: string; value?: number };

/**
 * One-click "Close bet". Re-derives the value at `now`; if `expectedValue` is given and differs, nothing
 * happens and the new value is returned (`value_changed`). Closing twice pays once (`not_open`).
 */
export async function closeBetForUser(db: Db, provider: OddsProvider, userId: string, input: unknown, now: Date): Promise<CloseBetResult> {
  const parsed = closeBetSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: "invalid_input", message: "Invalid request." };
  const { betId, expectedValue } = parsed.data;
  const q = await quoteCloseBet(db, provider, userId, betId, now);
  if (!q.ok) return q;
  if (expectedValue != null && expectedValue !== q.value)
    return { ok: false, code: "value_changed", message: "The value has changed. Review the new amount.", value: q.value };
  const closed = await closeBet(db, { betId, userId, payout: q.value });
  if (!closed) return { ok: false, code: "not_open", message: "This bet is already settled or closed." };
  const [wallet] = await db.select().from(schema.wallets).where(eq(schema.wallets.id, closed.walletId));
  return { ok: true, betId, payout: q.value, profit: q.value - closed.stake, balance: wallet?.balance ?? 0 };
}

