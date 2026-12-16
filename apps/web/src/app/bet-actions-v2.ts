"use server";

// Server actions for the advanced bet types (docs/adr/0008-advanced-bet-types.md). UI-agnostic: every action
// takes plain JSON-able input, authenticates, rate-limits, calls a service and returns a small result object.

import { revalidatePath } from "next/cache";
import { getViewer } from "@/lib/data";
import { POLICIES, limitByUser } from "@/server/rate-limit";
import { getReadyDb } from "@/server/db";
import { getProvider } from "@/server/provider";
import {
  closeBetForUser,
  listLiveBoard,
  placeFutureForUser,
  placeLiveBetForUser,
  placeRoundRobinForUser,
  placeSgpForUser,
  placeTeaserForUser,
  quoteCloseBet,
  quoteSgp,
  quoteTeaser,
  listBetGroupsForUser,
  listFuturesMarkets,
  type CloseBetResult,
  type CloseQuoteResult,
  type PlaceAdvancedResult,
  type SgpQuote,
  type TeaserQuote,
} from "@/server/bet-services";

export type ActionFailure = { ok: false; error: string; code?: string; currentOdds?: number; currentLine?: number | null; value?: number };
export type PlacedBet = { ok: true; betId: string; betIds: string[]; groupId: string | null; balance: number; totalStake: number; potentialPayout: number };

const RATE_LIMITED: ActionFailure = { ok: false, error: "You're placing bets too quickly. Wait a moment and try again.", code: "rate_limited" };
const SIGN_IN: ActionFailure = { ok: false, error: "Sign in to place bets.", code: "unauthenticated" };

/** Maps a service result to the action result; price/line changes carry the current values and a refresh hint. */
function toAction(res: PlaceAdvancedResult): PlacedBet | ActionFailure {
  if (res.ok) {
    revalidatePath("/", "layout");
    return { ok: true, betId: res.betId, betIds: res.betIds, groupId: res.groupId, balance: res.balance, totalStake: res.totalStake, potentialPayout: res.potentialPayout };
  }
  const changed = res.errors.find((e) => e.code === "odds_changed" || e.code === "line_changed");
  if (changed && "currentOdds" in changed)
    return { ok: false, code: changed.code, error: `${res.message} Refresh to see the latest price.`, currentOdds: changed.currentOdds, currentLine: changed.currentLine };
  return { ok: false, code: res.code ?? res.errors[0]?.code, error: res.message };
}

async function placeVia(run: (db: Awaited<ReturnType<typeof getReadyDb>>, userId: string) => Promise<PlaceAdvancedResult>): Promise<PlacedBet | ActionFailure> {
  const viewer = await getViewer();
  if (!viewer) return SIGN_IN;
  if (!(await limitByUser(POLICIES.placeBet, viewer.id))) return RATE_LIMITED;
  return toAction(await run(await getReadyDb(), viewer.id));
}

/** Same-game parlay. Input: { stake, legs: [{ selectionId, eventId, americanOdds, line }], contestId? } (2-6 legs, one game). */
export async function placeSgpAction(input: unknown): Promise<PlacedBet | ActionFailure> {
  return placeVia((db, userId) => placeSgpForUser(db, userId, input, new Date()));
}

/** Teaser. Input as for a parlay (2-6 spread/total legs, one league), sent at the CURRENT line/odds. */
export async function placeTeaserAction(input: unknown): Promise<PlacedBet | ActionFailure> {
  return placeVia((db, userId) => placeTeaserForUser(db, userId, input, new Date()));
}

/** Round robin. Input: { stakePerBet, legsPerParlay (k), legs: [3-8 legs], contestId? }. Stake debited = stakePerBet x C(N,k). */
export async function placeRoundRobinAction(input: unknown): Promise<PlacedBet | ActionFailure> {
  return placeVia((db, userId) => placeRoundRobinForUser(db, userId, input, new Date()));
}

/** Live single. Input: { stake, legs: [one leg at the quoted price], quotedAt (ms epoch of the quote), contestId? }. */
export async function placeLiveBetAction(input: unknown): Promise<PlacedBet | ActionFailure> {
  return placeVia((db, userId) => placeLiveBetForUser(db, getProvider(), userId, input, new Date()));
}

/** Futures. Input: { selectionId, americanOdds, stake } (season wallet only). */
export async function placeFutureAction(input: unknown): Promise<PlacedBet | ActionFailure> {
  return placeVia((db, userId) => placeFutureForUser(db, userId, input, new Date()));
}

/** One-click "Close bet". Input: { betId, expectedValue? }. A moved value returns code "value_changed" with `value`. */
export async function closeBetAction(input: unknown): Promise<{ ok: true; betId: string; payout: number; profit: number; balance: number } | ActionFailure> {
  const viewer = await getViewer();
  if (!viewer) return SIGN_IN;
  if (!(await limitByUser(POLICIES.placeBet, viewer.id))) return RATE_LIMITED;
  const res: CloseBetResult = await closeBetForUser(await getReadyDb(), getProvider(), viewer.id, input, new Date());
  if (!res.ok) return { ok: false, error: res.message, code: res.code, value: res.value };
  revalidatePath("/", "layout");
  return res;
}

// --- read-only helpers for the slip / bet cards (same auth + rate limit family, cheap) ---

export async function quoteCloseBetAction(betId: string): Promise<CloseQuoteResult | ActionFailure> {
  const viewer = await getViewer();
  if (!viewer) return SIGN_IN;
  if (typeof betId !== "string" || betId.length > 128) return { ok: false, error: "Bet not found.", code: "not_found" };
  return quoteCloseBet(await getReadyDb(), getProvider(), viewer.id, betId, new Date());
}

export async function quoteSgpAction(input: unknown): Promise<SgpQuote | ActionFailure> {
  const res = await quoteSgp(await getReadyDb(), input, new Date());
  return res.ok ? res : { ok: false, error: res.message, code: res.code ?? res.errors[0]?.code };
}

export async function quoteTeaserAction(input: unknown): Promise<TeaserQuote | ActionFailure> {
  const res = await quoteTeaser(await getReadyDb(), input, new Date());
  return res.ok ? res : { ok: false, error: res.message, code: res.code ?? res.errors[0]?.code };
}

/** Events in play with live state and live-priced markets; `quotedAt` is what the client sends back when betting. */
export async function liveBoardAction() {
  return listLiveBoard(getProvider(), new Date());
}

export async function futuresBoardAction() {
  return listFuturesMarkets(await getReadyDb(), { statuses: ["open"] });
}

export async function myRoundRobinsAction() {
  const viewer = await getViewer();
  if (!viewer) return [];
  return listBetGroupsForUser(await getReadyDb(), viewer.id);
}
