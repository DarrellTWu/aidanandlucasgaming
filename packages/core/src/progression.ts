// Progression (ADR 0011, docs/game-design/progression.md): XP levels, Rookie quests, cosmetic catalog and unlocks.
// Pure: no I/O. The db layer stores the XP ledger; everything here is derived from totals and facts.
import {
  FANDOM_SLOT_LEVELS,
  XP_LEVEL_STEP,
  XP_SEASON_BOARD_CHAMPION,
  XP_SEASON_BOARD_TOP10,
  XP_SEASON_BOARD_TOP100,
  XP_WEEK_BOARD,
  XP_WEEK_BOARD_TOP,
} from "./tuning";
import type { League } from "./types";

// --- Levels --------------------------------------------------------------------------------

/** XP needed to go from `level` to `level + 1`. */
export const xpToNext = (level: number): number => XP_LEVEL_STEP * (level + 1);

/** Total XP at which `level` starts: sum of xpToNext(1..level-1). Level 1 starts at 0. */
export function xpForLevel(level: number): number {
  const l = Math.max(1, Math.floor(level));
  return (XP_LEVEL_STEP * (l - 1) * (l + 2)) / 2;
}

export function levelForXp(xp: number): number {
  if (xp <= 0) return 1;
  // Closed-form estimate from xpForLevel(L) = (step / 2)(L - 1)(L + 2), then correct for rounding. No level cap.
  let level = Math.max(1, Math.floor((-1 + Math.sqrt(9 + (8 * xp) / XP_LEVEL_STEP)) / 2));
  while (xp >= xpForLevel(level + 1)) level++;
  while (level > 1 && xp < xpForLevel(level)) level--;
  return level;
}

export interface LevelProgress {
  level: number;
  xp: number;
  /** XP earned inside this level */
  into: number;
  /** XP this level takes */
  needed: number;
  /** 0..1 */
  fraction: number;
}

export function levelProgress(xp: number): LevelProgress {
  const total = Math.max(0, Math.floor(xp));
  const level = levelForXp(total);
  const into = total - xpForLevel(level);
  const needed = xpToNext(level);
  return { level, xp: total, into, needed, fraction: Math.min(1, into / needed) };
}

// --- Rookie quests (NPE) ---------------------------------------------------------------------

export const QUESTS = [
  { id: "pick_teams", label: "Pick your main and teams", hint: "Your main sport, plus a favourite team in each league", href: "/me/teams", xp: 100 },
  { id: "learn_odds", label: "Learn how odds work", hint: "A 60-second explainer", href: "/learn/odds", xp: 100 },
  { id: "first_bet", label: "Place your first bet", hint: "One pick, one price", href: "/", xp: 150 },
  { id: "first_parlay", label: "Build a parlay", hint: "Two or more legs on one slip", href: "/", xp: 150 },
  { id: "check_rank", label: "Check your season rank", hint: "Competition is the point", href: "/leaderboard", xp: 50 },
  { id: "enter_competition", label: "Enter a competition", hint: "Tournament, duel or pool", href: "/play", xp: 150 },
  { id: "join_group", label: "Join or start a group", hint: "Play with friends", href: "/groups", xp: 100 },
] as const;

export type QuestId = (typeof QUESTS)[number]["id"];
export const QUEST_TOTAL_XP: number = QUESTS.reduce((s, q) => s + q.xp, 0);

export interface QuestFacts {
  fandomPicks: number;
  /** The player has picked a main sport (what completes quest 1) */
  mainPicked: boolean;
  readOddsGuide: boolean;
  bets: number;
  multiLegBets: number;
  leaderboardVisited: boolean;
  competitionEntries: number;
  groups: number;
}

export const emptyQuestFacts = (): QuestFacts => ({ fandomPicks: 0, mainPicked: false, readOddsGuide: false, bets: 0, multiLegBets: 0, leaderboardVisited: false, competitionEntries: 0, groups: 0 });

const QUEST_DONE: Record<QuestId, (f: QuestFacts) => boolean> = {
  pick_teams: (f) => f.mainPicked,
  learn_odds: (f) => f.readOddsGuide,
  first_bet: (f) => f.bets > 0,
  first_parlay: (f) => f.multiLegBets > 0,
  check_rank: (f) => f.leaderboardVisited,
  enter_competition: (f) => f.competitionEntries > 0,
  join_group: (f) => f.groups > 0,
};

export interface QuestState {
  id: QuestId;
  label: string;
  hint: string;
  href: string;
  xp: number;
  done: boolean;
}

export interface QuestLine {
  quests: QuestState[];
  doneCount: number;
  total: number;
  complete: boolean;
  /** XP already earned from these quests / available in all */
  earnedXp: number;
  totalXp: number;
}

export function deriveQuests(facts: QuestFacts): QuestLine {
  const quests = QUESTS.map((q): QuestState => ({ ...q, done: QUEST_DONE[q.id](facts) }));
  const done = quests.filter((q) => q.done);
  return { quests, doneCount: done.length, total: quests.length, complete: done.length === quests.length, earnedXp: done.reduce((s, q) => s + q.xp, 0), totalXp: QUEST_TOTAL_XP };
}

// --- Daily / finish XP -------------------------------------------------------------------------

/** XP for a finish in a field of `entrants` (tournament or pool). 0 when the field is too small or the rank is outside the top fraction. */
export function finishXp(rank: number, entrants: number, winnerXp: number, topXp: number, topFraction: number, minEntrants: number): number {
  if (entrants < minEntrants || rank < 1) return 0;
  if (rank === 1) return winnerXp;
  return rank <= Math.max(1, Math.ceil(entrants * topFraction)) ? topXp : 0;
}

// --- Cosmetics ---------------------------------------------------------------------------------

export type CosmeticKind = "avatar" | "frame" | "title" | "skin";

export type AvatarShape = "star" | "bolt" | "heart" | "diamond" | "crown" | "ball" | "football" | "flame" | "rocket" | "ghost" | "skull" | "shield" | "target" | "pad" | "trophy" | "moon";

export interface AvatarDef {
  id: string;
  name: string;
  pack: "Starter" | "Arcade";
  shape: AvatarShape;
  bg: string;
  level: number;
}

const STARTER_AVATARS: AvatarDef[] = [
  { id: "star", name: "Star", pack: "Starter", shape: "star", bg: "#f6c945", level: 1 },
  { id: "bolt", name: "Bolt", pack: "Starter", shape: "bolt", bg: "#8fe3d0", level: 1 },
  { id: "heart", name: "Heart", pack: "Starter", shape: "heart", bg: "#ff8fb1", level: 1 },
  { id: "diamond", name: "Diamond", pack: "Starter", shape: "diamond", bg: "#9ad0ff", level: 1 },
  { id: "ball", name: "Hoops", pack: "Starter", shape: "ball", bg: "#ffb26b", level: 1 },
  { id: "football", name: "Gridiron", pack: "Starter", shape: "football", bg: "#c9a27a", level: 1 },
  { id: "target", name: "Bullseye", pack: "Starter", shape: "target", bg: "#c3a6ff", level: 1 },
  { id: "moon", name: "Night Owl", pack: "Starter", shape: "moon", bg: "#b8c4ff", level: 1 },
];
const ARCADE_AVATARS: AvatarDef[] = [
  { id: "crown", name: "Crown", pack: "Arcade", shape: "crown", bg: "#f6c945", level: 3 },
  { id: "flame", name: "Hot Streak", pack: "Arcade", shape: "flame", bg: "#ff9b7a", level: 3 },
  { id: "rocket", name: "Rocket", pack: "Arcade", shape: "rocket", bg: "#8fe3d0", level: 3 },
  { id: "ghost", name: "Ghost", pack: "Arcade", shape: "ghost", bg: "#e3dcff", level: 3 },
  { id: "skull", name: "Pixel Skull", pack: "Arcade", shape: "skull", bg: "#d4d4e0", level: 3 },
  { id: "shield", name: "Shield", pack: "Arcade", shape: "shield", bg: "#9ad0ff", level: 3 },
  { id: "pad", name: "Controller", pack: "Arcade", shape: "pad", bg: "#ff8fb1", level: 3 },
  { id: "trophy", name: "Trophy", pack: "Arcade", shape: "trophy", bg: "#f6c945", level: 3 },
];
export const AVATARS: readonly AvatarDef[] = [...STARTER_AVATARS, ...ARCADE_AVATARS];

export interface CosmeticDef {
  id: string;
  name: string;
  level: number;
  /** Frames: animated variants get a CSS animation */
  animated?: boolean;
  /** Earned by an award (XP board finishes), not by level. Equippable only while granted. */
  award?: boolean;
}

/** Cosmetic ids granted by XP board finishes (progression.md section 11). */
export const XP_BOARD_TITLE_ID = "grinder";
export const XP_BOARD_FRAME_ID = "marathon";

export const FRAMES: readonly CosmeticDef[] = [
  { id: "plain", name: "Plain", level: 1 },
  { id: "rookie", name: "Rookie", level: 4 },
  { id: "neon", name: "Neon", level: 7 },
  { id: "gold", name: "Gold", level: 9 },
  { id: "pulse", name: "Pulse", level: 10, animated: true },
  { id: "champion", name: "Champion", level: 20, animated: true },
  { id: XP_BOARD_FRAME_ID, name: "Marathon", level: 0, animated: true, award: true },
];

export const TITLES: readonly CosmeticDef[] = [
  { id: "newcomer", name: "Newcomer", level: 1 },
  { id: "rookie", name: "Rookie", level: 5 },
  { id: "parlay_pal", name: "Parlay Pal", level: 6 },
  { id: "line_watcher", name: "Line Watcher", level: 8 },
  { id: "veteran", name: "Veteran", level: 10 },
  { id: "board_regular", name: "Board Regular", level: 15 },
  { id: "legend", name: "Legend", level: 20 },
  { id: XP_BOARD_TITLE_ID, name: "Grinder of the Week", level: 0, award: true },
];

/** Slip skins are stubs: the catalog and equip work, the slip does not restyle yet. */
export const SKINS: readonly CosmeticDef[] = [
  { id: "classic", name: "Classic", level: 1 },
  { id: "midnight", name: "Midnight", level: 7 },
  { id: "sunset", name: "Sunset", level: 9 },
];

export const DEFAULT_COSMETICS = { avatar: "star", frame: "plain", title: "newcomer", skin: "classic" } as const;

const CATALOG: Record<CosmeticKind, readonly { id: string; name: string; level: number }[]> = { avatar: AVATARS, frame: FRAMES, title: TITLES, skin: SKINS };

export const cosmeticDef = (kind: CosmeticKind, id: string) => CATALOG[kind].find((c) => c.id === id);
export const isCosmeticKind = (k: string): k is CosmeticKind => k in CATALOG;
/** `granted` holds the active award grants as "kind:id"; award cosmetics are equippable only while granted. */
export const canEquip = (kind: CosmeticKind, id: string, level: number, granted?: ReadonlySet<string>): boolean => {
  const d = cosmeticDef(kind, id) as CosmeticDef | undefined;
  if (!d) return false;
  if (d.award) return granted?.has(`${kind}:${id}`) === true;
  return level >= d.level;
};
export const avatarById = (id: string | null | undefined): AvatarDef => AVATARS.find((a) => a.id === id) ?? AVATARS[0]!;

export interface Unlock {
  level: number;
  kind: CosmeticKind | "fandom";
  id: string;
  label: string;
}

/** Everything that unlocks at each level, for the Locker and the level-up sheet. */
export const UNLOCKS: readonly Unlock[] = [
  ...AVATARS.filter((a) => a.level > 1).map((a): Unlock => ({ level: a.level, kind: "avatar", id: a.id, label: `Avatar: ${a.name}` })),
  ...FRAMES.filter((c) => c.level > 1 && !c.award).map((c): Unlock => ({ level: c.level, kind: "frame", id: c.id, label: `Frame: ${c.name}` })),
  ...TITLES.filter((c) => c.level > 1 && !c.award).map((c): Unlock => ({ level: c.level, kind: "title", id: c.id, label: `Title: ${c.name}` })),
  ...SKINS.filter((c) => c.level > 1).map((c): Unlock => ({ level: c.level, kind: "skin", id: c.id, label: `Slip skin: ${c.name}` })),
  ...FANDOM_SLOT_LEVELS.map((l, i): Unlock => ({ level: l, kind: "fandom", id: `slot${i + 1}`, label: i === 0 ? "Fandom badge on your name" : "Second fandom badge" })),
].sort((a, b) => a.level - b.level);

export const unlocksAtLevel = (level: number): Unlock[] => UNLOCKS.filter((u) => u.level === level);

// --- Fandom ------------------------------------------------------------------------------------

/** How many fandom badges show next to your name at `level` (picks are free; this gates display). */
export const fandomSlots = (level: number): number => FANDOM_SLOT_LEVELS.filter((l) => level >= l).length;

export interface FandomPick {
  league: League;
  teamId: string;
}

/** Slug used as a team id (stable across renames of the display string only if the name is unchanged). */
export const teamIdFor = (teamName: string): string => teamName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** Three-letter code: initials of up to three words, padded from the first word. */
export function teamCode(teamName: string): string {
  const words = teamName.split(/\s+/).filter(Boolean);
  const initials = words.slice(0, 3).map((w) => w[0]!.toUpperCase()).join("");
  return (initials + (words[0] ?? "").slice(1).toUpperCase()).slice(0, 3).padEnd(2, "?");
}

const TEAM_COLORS = ["#ff8fb1", "#8fe3d0", "#f6c945", "#9ad0ff", "#c3a6ff", "#ffb26b", "#b6e36b", "#ff9b7a"];
export function teamColor(teamId: string): string {
  let h = 0;
  for (const c of teamId) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return TEAM_COLORS[h % TEAM_COLORS.length]!;
}

/** The picks that show as badges: first `fandomSlots(level)` in the order picked. */
export const shownFandom = <T>(picks: readonly T[], level: number): T[] => picks.slice(0, fandomSlots(level));

// --- Flair: everything a name needs to render -----------------------------------------------------

export interface PlayerFlair {
  /** Achievement id of the pinned diamond badge, if any (leaderboard rows show a small diamond) */
  diamond?: string | null;
  level: number;
  avatar: string;
  frame: string;
  title: string | null;
  fandom: { league: League; teamId: string; name: string }[];
  /** Main sport ("Your main"), when picked */
  main?: League | null;
}

export const titleName = (id: string): string => TITLES.find((t) => t.id === id)?.name ?? id;

// --- Board finishes (coin boards, paid when a week or season closes) -------------------------------

/** XP for finishing a closed coin board at `rank` (null / unranked pays nothing). Week: top 10. Season: top 100 / 10 / champion. */
export function boardFinishXp(kind: "week" | "season", rank: number | null): number {
  if (rank === null || rank < 1) return 0;
  if (kind === "week") return rank <= XP_WEEK_BOARD_TOP ? XP_WEEK_BOARD : 0;
  if (rank === 1) return XP_SEASON_BOARD_CHAMPION;
  if (rank <= 10) return XP_SEASON_BOARD_TOP10;
  if (rank <= 100) return XP_SEASON_BOARD_TOP100;
  return 0;
}
