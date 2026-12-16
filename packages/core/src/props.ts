import type { League, PropType } from "./types";

/** Prop types offered per league. */
export const PROP_TYPES_BY_LEAGUE: Record<League, readonly PropType[]> = {
  NBA: ["points"],
  NFL: ["pass_yds", "rush_yds"],
};

const PROP_UNIT: Record<PropType, string> = { points: "pts", pass_yds: "pass yds", rush_yds: "rush yds" };
const PROP_NAME: Record<PropType, string> = { points: "Points", pass_yds: "Passing yards", rush_yds: "Rushing yards" };

export const propUnit = (t: PropType): string => PROP_UNIT[t];
/** e.g. "Points", "Passing yards" */
export const propName = (t: PropType): string => PROP_NAME[t];

/** e.g. "Rex Thunderfoot Over 27.5 pts" */
export function propPickLabel(p: {
  playerName: string;
  propType: PropType;
  side: "over" | "under" | string;
  line: number | null;
}): string {
  const side = p.side === "over" ? "Over" : "Under";
  return `${p.playerName} ${side} ${p.line ?? ""} ${PROP_UNIT[p.propType]}`.replace(/\s+/g, " ").trim();
}
