import { flushPendingPushes, sendStreakAtRiskPushes } from "./push-services";
import {
  MAX_PARLAY_LEGS,
  MIN_STAKE,
  contestBetError,
  dayIdFor,
  planSystemPools,
  planSystemTournaments,
  gradeLeg,
  noVigProbabilities,
  potentialPayout,
  seasonIdFor,
  settleBetOfKind,
  validateSlip,
  type BetLegInput,
  type LegResult,
  type Market,
  type SlipError,
  type SportEvent,
  type BetKind,
} from "@alg/core";
import {
  InsufficientBalanceError,
  cancelUnresolvableEvents,
  createContest,
  createPool,
  getContest,
  getContestEntry,
  getJobLastSync,
  getSelectionsWithContext,
  getUserByDisplayName,
  getWalletForDay,
  isGroupMember,
  listOpenBetsWithLegs,
  placeBet,
  recordInviteSignup,
  releaseJobLease,
  schema,
  setJobLastSync,
  settleBet as dbSettleBet,
  tickBrackets,
  tickContests,
  tickLeagues,
  tickPoolsDetailed,
  tryAcquireJobLease,
  upsertEventsWithMarkets,
  listFuturesMarkets,
  voidFuturesMarket,
  type Db,
  type EventRow,
} from "@alg/db";
import type { OddsProvider } from "@alg/odds";
import { and, eq, gte, inArray, isNull, lt } from "drizzle-orm";
import { settleFutures, syncFutures } from "./futures-services";
import { awardBoardFinishes, awardPoolFinals } from "./progression-services";
import { notifyBracketTick, notifyPoolTick, notifyRecapsReady, notifyTailed, pruneOldNotifications } from "./notification-services";
import { betPlacementRefusal } from "./health-services";
import { slipSchema } from "../lib/schemas";
import { sanitizeRef } from "../lib/share-cards";
import {
  grantAchievementsFor,
  recordBracketChampion,
  recordContestOutcomes,
  recordLeagueChampion,
  recordGroupJoin,
  recordSettlements,
  verifyTailOrigin,
  type SettledBetInfo,
  type TailOrigin,
} from "./social-services";

const DAY_MS = 24 * 60 * 60 * 1000;
export const SYNC_STALE_MS = 2 * 60 * 1000;

const toSportEvent = (e: EventRow): SportEvent => ({
  id: e.id,
  league: e.league,
  homeTeam: e.homeTeam,
  awayTeam: e.awayTeam,
  startsAt: e.startsAt,
  status: e.status,
  homeScore: e.homeScore,
  awayScore: e.awayScore,
  playerStats: e.playerStats,
});

// ---------------------------------------------------------------------------
// Sync
// ---------------------------------------------------------------------------

/** Pulls fixtures from the provider (yesterday .. +7 days) into the database. Returns events synced. */
export async function syncOdds(db: Db, provider: OddsProvider, now: Date): Promise<number> {
  const snapshots = await provider.listEvents({
    from: new Date(now.getTime() - DAY_MS),
    to: new Date(now.getTime() + 7 * DAY_MS),
    now,
  });
  await upsertEventsWithMarkets(db, snapshots);
  return snapshots.length;
}

// ---------------------------------------------------------------------------
// Retired ids (odds-seed rotation)
// ---------------------------------------------------------------------------

/**
 * Closes out what the provider can no longer resolve: events and futures markets whose ids were issued under
 * another feed epoch (for the simulated feed, another ODDS_SEED or the legacy id format). An event already stored
 * as final keeps its stored result and settles from it; a scheduled or live one is cancelled, so its bet legs and
 * pool picks are voided and stakes refunded by the normal settlement path. Open futures markets are voided with
 * refunds. Without this, a rotated seed would grade an old id against a different matchup (audit O-09).
 * Runs before futures sync so a voided month frees its slot for the new market. Returns what changed.
 */
export async function retireUnresolvable(db: Db, provider: OddsProvider, now: Date): Promise<{ events: number; futuresBets: number }> {
  const pending = await db
    .select({ id: schema.events.id })
    .from(schema.events)
    .where(inArray(schema.events.status, ["scheduled", "live"]));
  const retired = pending.map((r) => r.id).filter((id) => provider.isRetiredEventId(id));
  const cancelled = await cancelUnresolvableEvents(db, retired);
  let futuresBets = 0;
  for (const m of await listFuturesMarkets(db, { statuses: ["open", "closed"] })) {
    if (provider.isRetiredFuturesMarketId(m.id)) futuresBets += (await voidFuturesMarket(db, m.id, now)).length;
  }
  if (cancelled.length > 0 || futuresBets > 0)
    console.warn(`[tick] retired ${cancelled.length} unresolvable events and voided ${futuresBets} futures bets (odds seed changed?)`);
  return { events: cancelled.length, futuresBets };
}

// ---------------------------------------------------------------------------
// Settlement
// ---------------------------------------------------------------------------

/** Grades every open bet whose legs are all decided and pays it out. Idempotent. Returns bets settled. */
export async function settleOpenBets(db: Db, provider: OddsProvider, now: Date): Promise<number> {
  const open = await listOpenBetsWithLegs(db);
  if (open.length === 0) return 0;

  const eventIds = [...new Set(open.flatMap((b) => b.legs.map((l) => l.eventId)))];
  const fresh = await provider.getEvents(eventIds, now);
  const freshById = new Map(fresh.map((e) => [e.id, e]));
  // Persist the latest status/scores (no markets: this only touches the event rows).
  await upsertEventsWithMarkets(
    db,
    fresh.map((event) => ({ event, markets: [] })),
  );

  // Events the provider did not return fall back to what we have stored.
  const missing = eventIds.filter((id) => !freshById.has(id));
  if (missing.length > 0) {
    const rows = await db.select().from(schema.events).where(inArray(schema.events.id, missing));
    for (const r of rows) freshById.set(r.id, toSportEvent(r));
  }

  let settled = 0;
  const settledInfo: SettledBetInfo[] = [];
  for (const bet of open) {
    if (bet.kind === "future" || bet.legs.length === 0) continue; // futures settle through their market
    const results: { legId: string; result: LegResult }[] = [];
    let complete = true;
    for (const leg of bet.legs) {
      const event = freshById.get(leg.eventId);
      const result = event
        ? gradeLeg(
            {
              selectionId: leg.selectionId,
              eventId: leg.eventId,
              marketType: leg.marketType,
              side: leg.side,
              americanOdds: leg.americanOdds,
              line: leg.line,
              propType: leg.propType,
              playerName: leg.playerName,
            },
            event,
          )
        : null;
      if (result === null) {
        complete = false;
        break;
      }
      results.push({ legId: leg.id, result });
    }
    if (!complete) continue;

    const outcome = settleBetOfKind({
      kind: bet.kind as BetKind,
      stake: bet.stake,
      potentialPayout: bet.potentialPayout,
      league: freshById.get(bet.legs[0]!.eventId)?.league,
      results: bet.legs.map((l) => ({ americanOdds: l.americanOdds, result: results.find((r) => r.legId === l.id)!.result })),
    });
    const done = await dbSettleBet(db, {
      betId: bet.id,
      legResults: results,
      status: outcome.status,
      payout: outcome.payout,
    });
    if (done) {
      settled++;
      settledInfo.push({ bet, status: outcome.status, payout: outcome.payout });
    }
  }
  if (settledInfo.length > 0) {
    // Feed items + achievements are derived data: a failure here must never undo or block settlement.
    try {
      await recordSettlements(db, settledInfo, now);
    } catch (e) {
      console.error("[settle] social follow-ups failed", e);
    }
  }
  return settled;
}

// ---------------------------------------------------------------------------
// Place bet
// ---------------------------------------------------------------------------

export interface SlipLegRequest {
  selectionId: string;
  eventId: string;
  americanOdds: number;
  line: number | null;
}

export interface SlipRequest {
  stake: number;
  legs: SlipLegRequest[];
}

export type PlaceBetResult =
  | { ok: true; betId: string; stake: number; potentialPayout: number; balance: number }
  | { ok: false; errors: SlipError[]; message: string; code?: string };

const fail = (errors: SlipError[]): PlaceBetResult => ({
  ok: false,
  errors,
  message: errors.map((e) => e.message).join(" "),
});

/** Contest-level refusals (not a slip problem): carried as `code` instead of a SlipError. */
const failContest = (code: string, message: string): PlaceBetResult => ({ ok: false, errors: [], message, code });

export type SlipContextEntry = Awaited<ReturnType<typeof getSelectionsWithContext>>[number];

export type SlipContext =
  | {
      ok: true;
      contexts: SlipContextEntry[];
      ctxById: Map<string, SlipContextEntry>;
      markets: Map<string, Market>;
      events: Map<string, SportEvent>;
      /** the legs as stored (event/market/side derived from the selection, price from the client) */
      legs: BetLegInput[];
    }
  | { ok: false; errors: SlipError[] };

/**
 * Loads everything validateSlip needs for a set of requested legs. The event a leg belongs to is derived
 * from the stored selection, never from the client; a client eventId that disagrees is rejected (it could
 * otherwise dodge the one-per-event and started checks).
 */
export async function loadSlipContext(db: Db, reqLegs: SlipLegRequest[]): Promise<SlipContext> {
  const contexts = await getSelectionsWithContext(db, reqLegs.map((l) => l.selectionId));
  const ctxById = new Map(contexts.map((c) => [c.selection.id, c]));

  // Load every selection of each touched market (needed for no-vig probabilities).
  const marketIds = [...new Set(contexts.map((c) => c.market.id))];
  const allSelections = marketIds.length
    ? await db.select().from(schema.selections).where(inArray(schema.selections.marketId, marketIds))
    : [];

  const markets = new Map<string, Market>();
  for (const c of contexts) {
    if (markets.has(c.market.id)) continue;
    markets.set(c.market.id, {
      id: c.market.id,
      eventId: c.market.eventId,
      type: c.market.type,
      status: c.market.status,
      propType: c.market.propType,
      playerName: c.market.playerName,
      live: c.market.live,
      playerTeam: c.market.playerTeam,
      selections: allSelections
        .filter((s) => s.marketId === c.market.id)
        .map((s) => ({ id: s.id, marketId: s.marketId, side: s.side, americanOdds: s.americanOdds, line: s.line })),
    });
  }
  const events = new Map<string, SportEvent>();
  for (const c of contexts) events.set(c.event.id, toSportEvent(c.event));

  const mismatched = reqLegs.filter((l) => {
    const ctx = ctxById.get(l.selectionId);
    return ctx !== undefined && ctx.event.id !== l.eventId;
  });
  if (mismatched.length > 0) {
    return {
      ok: false,
      errors: mismatched.map((l) => ({ code: "selection_not_found" as const, message: "Selection not found.", selectionId: l.selectionId })),
    };
  }

  const legs: BetLegInput[] = reqLegs.map((l) => {
    const ctx = ctxById.get(l.selectionId);
    return {
      selectionId: l.selectionId,
      eventId: ctx?.event.id ?? l.eventId,
      marketType: ctx?.market.type ?? "moneyline",
      side: ctx?.selection.side ?? "home",
      americanOdds: l.americanOdds,
      line: l.line,
      propType: ctx?.market.propType ?? null,
      playerName: ctx?.market.playerName ?? null,
    };
  });
  return { ok: true, contexts, ctxById, markets, events, legs };
}

/** The wallet a bet is placed from: the season wallet, or the contest wallet after the contest checks. */
export async function resolveBetWallet(
  db: Db,
  userId: string,
  contestId: string | null,
  contexts: { event: { league: "NFL" | "NBA"; startsAt: Date } }[],
  now: Date,
): Promise<{ ok: true; wallet: { balance: number } } | { ok: false; result: PlaceBetResult }> {
  if (contestId) {
    const contest = await getContest(db, contestId);
    const entry = contest ? await getContestEntry(db, contestId, userId) : null;
    if (!contest) return { ok: false, result: failContest("contest_not_found", "That contest does not exist.") };
    if (!entry) return { ok: false, result: failContest("not_entered", "Enter this contest before betting in it.") };
    const refusal = contestBetError(
      contest,
      contexts.map((c) => ({ league: c.event.league, startsAt: c.event.startsAt })),
      now,
    );
    if (refusal) return { ok: false, result: failContest(refusal.code, refusal.message) };
    const [w] = await db.select().from(schema.wallets).where(eq(schema.wallets.id, entry.walletId));
    return { ok: true, wallet: w! };
  }
  return { ok: true, wallet: await getWalletForDay(db, userId, seasonIdFor(now), dayIdFor(now)) };
}

/** Structured failure for slip validation errors (shared by every bet-placement service). */
export const failSlip = (errors: SlipError[]): PlaceBetResult => fail(errors);
export const failWith = failContest;

/** Maps a malformed slip to the closest structured SlipErrors (the schema itself carries no codes). */
function slipIssues(slip: SlipRequest): SlipError[] {
  const errors: SlipError[] = [];
  const stake = (slip as { stake?: unknown })?.stake;
  const legs = (slip as { legs?: unknown })?.legs;
  if (typeof stake !== "number" || !Number.isInteger(stake)) {
    errors.push({ code: "stake_not_integer", message: "Stake must be a whole number of coins." });
  } else if (stake < MIN_STAKE) {
    errors.push({ code: "stake_too_low", message: `Minimum stake is ${MIN_STAKE} coins.`, min: MIN_STAKE });
  }
  if (!Array.isArray(legs) || legs.length === 0) errors.push({ code: "no_legs", message: "Add at least one selection." });
  else if (legs.length > MAX_PARLAY_LEGS) {
    errors.push({ code: "too_many_legs", message: `A slip can have at most ${MAX_PARLAY_LEGS} legs.`, max: MAX_PARLAY_LEGS });
  }
  if (errors.length === 0) errors.push({ code: "selection_not_found", message: "Invalid bet slip.", selectionId: "" });
  return errors;
}

/**
 * Places a bet. Season wallet by default; pass `contestId` to bet from that contest's wallet
 * (the user must be entered, the contest open/live, and every leg an eligible game).
 */
export async function placeBetForUser(
  db: Db,
  userId: string,
  slip: SlipRequest,
  now: Date,
  contestId: string | null = null,
  /** Mark this bet as a tail / fade of another player's shared bet (verified server-side). */
  origin: TailOrigin | null = null,
): Promise<PlaceBetResult> {
  // Defence in depth: callers parse with zod first, but the service must not trust its input either.
  const parsed = slipSchema.safeParse(slip);
  if (!parsed.success) return fail(slipIssues(slip));
  slip = parsed.data;

  const refusal = await betPlacementRefusal(db, userId, now);
  if (refusal) return failContest(refusal.code, refusal.message);

  const seasonId = seasonIdFor(now);
  const dayId = dayIdFor(now);

  let originalOwnerId: string | null = null;
  if (origin) {
    if (contestId) return failContest("tail_invalid", "Contest bets can't tail or fade other bets.");
    const check = await verifyTailOrigin(db, userId, origin, slip.legs.map((l) => l.selectionId), now);
    if (!check.ok) return failContest("tail_invalid", check.message);
    originalOwnerId = check.originalOwnerId;
  }

  const loaded = await loadSlipContext(db, slip.legs);
  if (!loaded.ok) return fail(loaded.errors);
  const { contexts, ctxById, markets, events, legs } = loaded;

  const walletRes = await resolveBetWallet(db, userId, contestId, contexts, now);
  if (!walletRes.ok) return walletRes.result;
  const wallet = walletRes.wallet;
  const validation = validateSlip({ stake: slip.stake, balance: wallet.balance, legs, now, events, markets });
  if (!validation.ok) return fail(validation.errors);

  // validateSlip guarantees each leg's selection and market exist and prices match the stored ones.
  const dbLegs = legs.map((leg) => {
    const ctx = ctxById.get(leg.selectionId)!;
    const siblings = markets.get(ctx.market.id)!.selections;
    const probs = noVigProbabilities(siblings.map((s) => s.americanOdds));
    const idx = siblings.findIndex((s) => s.id === leg.selectionId);
    return { ...leg, impliedProbNoVig: probs[idx]! };
  });
  const payout = potentialPayout(slip.stake, legs);

  try {
    const bet = await placeBet(db, {
      userId,
      seasonId,
      dayId,
      contestId,
      stake: slip.stake,
      potentialPayout: payout,
      legs: dbLegs,
      tailedFromBetId: origin?.betId ?? null,
      tailMode: origin?.mode ?? null,
      placedAt: now,
    });
    if (originalOwnerId && origin) {
      await notifyTailed(db, { tailerId: userId, originalOwnerId, originalBetId: origin.betId, newBetId: bet.id, mode: origin.mode, now });
      // Tastemaker counts tailers: re-check the original bettor. Never fail a placed bet over it.
      try {
        await grantAchievementsFor(db, originalOwnerId, now);
      } catch (e) {
        console.error("[tail] achievements failed", e);
      }
    }
    return {
      ok: true,
      betId: bet.id,
      stake: bet.stake,
      potentialPayout: bet.potentialPayout,
      balance: wallet.balance - slip.stake,
    };
  } catch (e) {
    if (e instanceof InsufficientBalanceError) {
      return fail([{ code: "insufficient_balance", message: "Stake exceeds your balance." }]);
    }
    throw e;
  }
}

// ---------------------------------------------------------------------------
// System tournaments
// ---------------------------------------------------------------------------

/**
 * Creates the flagship tournaments implied by the synced fixtures ("NBA Night", "NFL Sunday Open";
 * see core planSystemTournaments). Idempotent: each is keyed (e.g. "nba-night:2026-12-16").
 * Returns how many were planned (existing ones are returned untouched by createContest).
 */
export async function ensureSystemTournaments(db: Db, now: Date): Promise<number> {
  const rows = await db
    .select({ league: schema.events.league, startsAt: schema.events.startsAt })
    .from(schema.events)
    .where(and(gte(schema.events.startsAt, now), lt(schema.events.startsAt, new Date(now.getTime() + 9 * DAY_MS))));
  const plans = planSystemTournaments(rows, now);
  for (const p of plans) {
    await createContest(db, {
      kind: "tournament",
      name: p.name,
      createdBy: null,
      visibility: "public",
      leagues: p.leagues,
      startsAt: p.startsAt,
      endsAt: p.endsAt,
      systemKey: p.key,
      now,
    });
  }
  return plans.length;
}

// ---------------------------------------------------------------------------
// System pools
// ---------------------------------------------------------------------------

/**
 * Pulls the latest status/scores for stored events that should have started but are not yet final
 * (pools grade from these rows, and bets are not the only reason an event needs a refresh).
 */
export async function refreshStartedEvents(db: Db, provider: OddsProvider, now: Date): Promise<number> {
  const rows = await db
    .select({ id: schema.events.id })
    .from(schema.events)
    .where(and(inArray(schema.events.status, ["scheduled", "live"]), lt(schema.events.startsAt, now)))
    .limit(300);
  if (rows.length === 0) return 0;
  const fresh = await provider.getEvents(rows.map((r) => r.id), now);
  await upsertEventsWithMarkets(db, fresh.map((event) => ({ event, markets: [] })));
  return fresh.length;
}

/**
 * Creates the pools implied by the synced fixtures (monthly "NFL Survivor", weekly "NBA Pick'em";
 * see core planSystemPools). Idempotent: each is keyed (e.g. "nfl-survivor:2026-12").
 */
export async function ensureSystemPools(db: Db, now: Date): Promise<number> {
  const rows = await db
    .select({ league: schema.events.league, startsAt: schema.events.startsAt, status: schema.events.status })
    .from(schema.events)
    .where(and(gte(schema.events.startsAt, new Date(now.getTime() - DAY_MS)), lt(schema.events.startsAt, new Date(now.getTime() + 9 * DAY_MS))));
  const plans = planSystemPools(rows, now);
  for (const p of plans) {
    await createPool(db, {
      kind: p.kind,
      name: p.name,
      league: p.league,
      createdBy: null,
      visibility: "public",
      startsAt: p.startsAt,
      endsAt: p.endsAt,
      systemKey: p.key,
      now,
    });
  }
  return plans.length;
}

// ---------------------------------------------------------------------------
// Tick
// ---------------------------------------------------------------------------

/** How long one instance may hold the tick lease before others may take over (it is released on finish). */
export const TICK_LEASE_MS = 3 * 60 * 1000;
const TICK_JOB = "tick";

export interface TickResult {
  /** false when another instance (or process sharing the database) was already ticking, so this call skipped. */
  ran: boolean;
}

const inFlight = new WeakMap<object, Promise<TickResult>>();

/**
 * Sync odds (if the last sync by any instance is older than 2 minutes), settle open bets, create flagship
 * tournaments, then advance contests (expire duels, go live, finalize), then brackets and leagues (advance
 * winners, create match duels), then create system pools, grade pool picks and finalize pools; then the
 * progression/notification follow-ups (board-finish XP + achievements, recap notices, pruning, streak-at-risk
 * pushes, quiet-hours push flush).
 *
 * Concurrency: callers in one process share one in-flight run, and across instances a database lease
 * (`job_leases`, TICK_LEASE_MS) lets one run at a time while the others skip (`ran: false`). The lease is
 * a load guard, not the safety net: every step is idempotent on its own (conditional updates, row locks,
 * unique keys), so an overlap after a lease expires mid-run cannot double-pay or double-create.
 */
export function tick(db: Db, provider: OddsProvider, now: Date): Promise<TickResult> {
  const running = inFlight.get(db);
  if (running) return running;
  const run = (async (): Promise<TickResult> => {
    const holder = crypto.randomUUID();
    if (!(await tryAcquireJobLease(db, TICK_JOB, holder, TICK_LEASE_MS))) return { ran: false };
    try {
      await tickSteps(db, provider, now);
    } finally {
      await releaseJobLease(db, TICK_JOB, holder).catch((e) => console.error("[tick] lease release failed", e));
    }
    return { ran: true };
  })().finally(() => inFlight.delete(db));
  inFlight.set(db, run);
  return run;
}

async function tickSteps(db: Db, provider: OddsProvider, now: Date): Promise<void> {
  await retireUnresolvable(db, provider, now);
  const last = await getJobLastSync(db, TICK_JOB);
  if (last === null || Math.abs(now.getTime() - last.getTime()) >= SYNC_STALE_MS) {
    await syncOdds(db, provider, now);
    await setJobLastSync(db, TICK_JOB, now);
  }
  await syncFutures(db, provider, now);
  await settleOpenBets(db, provider, now);
  await settleFutures(db, provider, now);
  await ensureSystemTournaments(db, now);
  const ticked = await tickContests(db, now);
  for (const id of ticked.finalizedIds) {
    try {
      await recordContestOutcomes(db, id, now);
    } catch (e) {
      console.error("[tick] contest follow-ups failed", e);
    }
  }
  // Bracket rounds and league weeks build on finalized duels, so they run right after contests.
  try {
    const brackets = await tickBrackets(db, now);
    await notifyBracketTick(db, brackets, now);
    for (const f of brackets.finalized) await recordBracketChampion(db, f.bracketId, f.championUserId, now);
    const leagues = await tickLeagues(db, now);
    for (const f of leagues.finalized) await recordLeagueChampion(db, f.leagueId, f.championUserId, now);
  } catch (e) {
    console.error("[tick] brackets/leagues failed", e);
  }
  await ensureSystemPools(db, now);
  await refreshStartedEvents(db, provider, now);
  const poolDetail = await tickPoolsDetailed(db, now);
  await notifyPoolTick(db, poolDetail, now);
  await awardPoolFinals(db, poolDetail, now);
  // Progression and notification follow-ups (kind-curie): idempotent via dedupe keys, so a lease overlap is harmless.
  try {
    for (const userId of await awardBoardFinishes(db, now)) await grantAchievementsFor(db, userId, now);
  } catch (e) {
    console.error("[tick] board finishes failed", e);
  }
  await notifyRecapsReady(db, now);
  await pruneOldNotifications(db, now);
  await sendStreakAtRiskPushes(db, now);
  await flushPendingPushes(db, now);
}

// ---------------------------------------------------------------------------
// Referrals
// ---------------------------------------------------------------------------

/**
 * Call right after an account is created. With a valid group invite code it credits the group's
 * owner as referrer (recognition only, no rewards) and joins the new user to the group.
 * Returns the joined group's id, or null (no/unknown code). Never throws for bad codes.
 */
export async function registerSignup(db: Db, userId: string, inviteCode: string | null | undefined): Promise<string | null> {
  if (!inviteCode) return null;
  const group = await recordInviteSignup(db, userId, inviteCode);
  if (!group) return null;
  // Derived data: failures never fail a sign-up.
  try {
    if (await isGroupMember(db, group.id, userId)) await recordGroupJoin(db, userId, group.id, group.name, new Date());
    if (group.ownerId !== userId) await grantAchievementsFor(db, group.ownerId, new Date()); // Recruiter
  } catch (e) {
    console.error("[sign-up] social follow-ups failed", e);
  }
  return group.id;
}

/**
 * Records a sign-up that came from a shared link (`?ref=<displayName>`): credits that player as the referrer.
 * Recognition only (plus referral XP once the new player finishes the Rookie quests). First referral wins: a sign-up
 * that already has a referrer or invite code is left alone; unknown names and self-referrals are ignored.
 * Returns true when a referral was recorded. Never throws.
 */
export async function recordShareReferral(db: Db, newUserId: string, rawRef: unknown): Promise<boolean> {
  const name = sanitizeRef(rawRef);
  if (!name) return false;
  try {
    const referrer = await getUserByDisplayName(db, name);
    if (!referrer || referrer.id === newUserId) return false;
    const updated = await db
      .update(schema.user)
      .set({ referredByUserId: referrer.id })
      .where(and(eq(schema.user.id, newUserId), isNull(schema.user.referredByUserId), isNull(schema.user.signupInviteCode)))
      .returning({ id: schema.user.id });
    if (updated.length === 0) return false;
    await grantAchievementsFor(db, referrer.id, new Date()); // Talent Scout counts referrals
    return true;
  } catch (e) {
    console.error("[sign-up] share referral failed", e);
    return false;
  }
}
