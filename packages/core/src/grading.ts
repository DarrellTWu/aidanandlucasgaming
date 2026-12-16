import { potentialPayout } from "./slip";
import type { BetLegInput, BetStatus, LegResult, SportEvent } from "./types";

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
