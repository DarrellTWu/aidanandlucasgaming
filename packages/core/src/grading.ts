import { potentialPayout } from "./slip";
import { settleTeaser } from "./teaser";
import type { BetKind, BetLegInput, BetStatus, League, LegResult, SportEvent } from "./types";

/** Grades a leg against the event; null while the event is not final/cancelled. */
export function gradeLeg(leg: BetLegInput, event: SportEvent): LegResult | null {
  if (event.status === "cancelled") return "void";
  if (event.status !== "final") return null;
  const { homeScore: h, awayScore: a } = event;
  if (h === null || a === null) return null;

  const cmp = (diff: number): LegResult => (diff > 0 ? "won" : diff < 0 ? "lost" : "push");

  if (leg.marketType === "player_prop") {
    if (!leg.propType || !leg.playerName || leg.line === null) return "void"; // malformed leg: refund
    if (!event.playerStats) return null; // final, but the player stats have not arrived yet
    const statLine = event.playerStats.find((p) => p.playerName === leg.playerName);
    const value = statLine?.stats[leg.propType];
    if (value === undefined) return "void"; // did not play / stat not tracked: refund
    return cmp(leg.side === "over" ? value - leg.line : leg.line - value);
  }

  switch (leg.marketType) {
    case "moneyline":
      // Tie is a push for either side.
      return cmp(leg.side === "home" ? h - a : a - h);
    case "spread": {
      const line = leg.line ?? 0;
      return cmp(leg.side === "home" ? h + line - a : a + line - h);
    }
    case "total": {
      const line = leg.line ?? 0;
      return cmp(leg.side === "over" ? h + a - line : line - (h + a));
    }
  }
}

export interface LegSettlement {
  americanOdds: number;
  result: LegResult;
}

/** Settles a bet. Pushed/void legs drop out of a parlay; payout includes stake. */
export function settleBet(
  stake: number,
  results: LegSettlement[],
): { status: BetStatus; payout: number } {
  for (const r of results) {
    if (!r || !r.result) throw new Error("Cannot settle bet: missing leg result");
  }
  if (results.length === 0) throw new Error("Cannot settle bet with no legs");
  if (results.some((r) => r.result === "lost")) return { status: "lost", payout: 0 };
  const won = results.filter((r) => r.result === "won");
  if (won.length === 0) {
    const anyPush = results.some((r) => r.result === "push");
    return { status: anyPush ? "push" : "void", payout: stake };
  }
  return { status: "won", payout: potentialPayout(stake, won) };
}

export interface KindSettleInput {
  kind: BetKind;
  stake: number;
  /** price locked at placement (used by SGPs, whose price is not a product of the leg odds) */
  potentialPayout: number;
  results: LegSettlement[];
  /** teasers: the league the bet's legs are in */
  league?: League;
}

/**
 * Settles any leg-based bet by kind. standard: see settleBet. sgp: all legs won pays the locked price; any
 * lost leg loses; a pushed/void leg (and no loss) refunds the stake (the combined price no longer applies).
 * teaser: see settleTeaser.
 */
export function settleBetOfKind(input: KindSettleInput): { status: Exclude<BetStatus, "open" | "closed">; payout: number } {
  const { kind, stake, results } = input;
  if (results.length === 0) throw new Error("Cannot settle bet with no legs");
  for (const r of results) if (!r || !r.result) throw new Error("Cannot settle bet: missing leg result");
  if (kind === "sgp") {
    if (results.some((r) => r.result === "lost")) return { status: "lost", payout: 0 };
    if (results.every((r) => r.result === "won")) return { status: "won", payout: input.potentialPayout };
    return { status: results.some((r) => r.result === "push") ? "push" : "void", payout: stake };
  }
  if (kind === "teaser") {
    if (!input.league) throw new Error("Teaser settlement needs the league");
    return settleTeaser(stake, results.map((r) => r.result), input.league);
  }
  if (kind === "future") throw new Error("Futures settle through their market");
  return settleBet(stake, results) as { status: Exclude<BetStatus, "open" | "closed">; payout: number };
}
