// Display labels for a stored pick. Pure, shared by pages and services.
import { propName, propPickLabel, type MarketType, type PropType, type SelectionSide } from "@alg/core";
import { formatLine } from "./odds-math";

export interface PickLike {
  marketType: MarketType;
  side: SelectionSide;
  line: number | null;
  propType?: PropType | null;
  playerName?: string | null;
}

/** e.g. "Summit Peaks -3.5", "Over 224.5", "Rex Thunderfoot Over 27.5 pts" */
export function pickLabelFor(p: PickLike, teams: { homeTeam?: string | null; awayTeam?: string | null }): string {
  const team = p.side === "home" ? teams.homeTeam : teams.awayTeam;
  if (p.marketType === "player_prop" && p.propType && p.playerName) {
    return propPickLabel({ playerName: p.playerName, propType: p.propType, side: p.side, line: p.line });
  }
  if (p.marketType === "moneyline") return team ?? p.side;
  if (p.marketType === "spread") return `${team ?? p.side} ${p.line === null ? "" : formatLine(p.line, true)}`.trim();
  return `${p.side === "over" ? "Over" : "Under"} ${p.line ?? ""}`.trim();
}

export function marketLabelFor(p: Pick<PickLike, "marketType" | "propType">): string {
  if (p.marketType === "player_prop" && p.propType) return `Player prop · ${propName(p.propType)}`;
  return p.marketType === "moneyline" ? "Moneyline" : p.marketType === "spread" ? "Spread" : "Total";
}
