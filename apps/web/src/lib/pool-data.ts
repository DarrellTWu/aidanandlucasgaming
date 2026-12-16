// Data-access for pools pages. Server-only. View models are plain serialisable objects.
import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import {
  PROP_ENTRY_MAX,
  PROP_ENTRY_MIN,
  PROP_PAYOUT_POINTS,
  POOL_KIND_LABEL,
  currentRoundKey,
  isEventOpen,
  joinPoolError,
  propName,
  propPickLabel,
  roundLabel,
  sortSurvivors,
  survivorEntryDeadline,
  survivorReasonLabel,
  type League,
  type LegResult,
  type PoolKind,
  type PoolStatus,
  type PropType,
} from "@alg/core";
import {
  getPoolDetail,
  listGroupPools,
  listPoolLobby,
  schema,
  getGroup,
  type PoolDetail,
  type PoolListItem,
} from "@alg/db";
import { getDbAfterTick } from "@/server/runtime";
import { getViewer } from "./data";
import { formatLine } from "./odds-math";
import { idSchema } from "./schemas";

const whenFmt = new Intl.DateTimeFormat("en-US", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
const dayFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" });
export const whenLabel = (d: Date) => `${whenFmt.format(d)} ET`;
const windowLabel = (a: Date, b: Date) => `${dayFmt.format(a)} – ${dayFmt.format(new Date(b.getTime() - 1))}`;

export const STATUS_LABEL: Record<PoolStatus, string> = {
  open: "Opens soon",
  live: "Under way",
  final: "Final",
  cancelled: "Cancelled",
};

export interface PoolCardView {
  id: string;
  name: string;
  kind: PoolKind;
  kindLabel: string;
  league: League;
  status: PoolStatus;
  statusLabel: string;
  windowLabel: string;
  entrants: number;
  entered: boolean;
  groupName: string | null;
}

export interface PoolLobbyView {
  signedIn: boolean;
  featured: PoolCardView[];
  group: PoolCardView[];
  mine: PoolCardView[];
}

async function groupNameMap(db: Awaited<ReturnType<typeof getDbAfterTick>>, items: PoolListItem[]) {
  const ids = [...new Set(items.map((i) => i.pool.groupId).filter((x): x is string => !!x))];
  if (ids.length === 0) return new Map<string, string>();
  const rows = await db.select({ id: schema.groups.id, name: schema.groups.name }).from(schema.groups).where(inArray(schema.groups.id, ids));
  return new Map(rows.map((r) => [r.id, r.name]));
}

function toCard(i: PoolListItem, names: Map<string, string>): PoolCardView {
  const p = i.pool;
  return {
    id: p.id,
    name: p.name,
    kind: p.kind,
    kindLabel: POOL_KIND_LABEL[p.kind],
    league: p.league,
    status: p.status,
    statusLabel: STATUS_LABEL[p.status],
    windowLabel: windowLabel(p.startsAt, p.endsAt),
    entrants: i.entrants,
    entered: i.entered,
    groupName: p.groupId ? (names.get(p.groupId) ?? null) : null,
  };
}

export async function getPoolLobby(): Promise<PoolLobbyView> {
  const viewer = await getViewer();
  const db = await getDbAfterTick();
  const lobby = await listPoolLobby(db, viewer?.id ?? null);
  const names = await groupNameMap(db, [...lobby.featured, ...lobby.group, ...lobby.mine]);
  return {
    signedIn: viewer !== null,
    featured: lobby.featured.map((i) => toCard(i, names)),
    group: lobby.group.map((i) => toCard(i, names)),
    mine: lobby.mine.map((i) => toCard(i, names)),
  };
}

/** A group's pools for its page (the caller has already checked membership). */
export async function getGroupPools(groupId: string): Promise<PoolCardView[]> {
  const viewer = await getViewer();
  const db = await getDbAfterTick();
  const items = await listGroupPools(db, groupId, viewer?.id ?? null);
  const name = (await getGroup(db, groupId))?.name ?? null;
  return items.map((i) => toCard(i, new Map(name ? [[groupId, name]] : [])));
}

// ---------------------------------------------------------------------------
// Pool page
// ---------------------------------------------------------------------------

export interface GameView {
  eventId: string;
  label: string; // "Away @ Home"
  homeTeam: string;
  awayTeam: string;
  startsLabel: string;
  /** can still be picked (scheduled and not started) */
  open: boolean;
  statusText: string; // "Locks Thu 8:15 PM ET", "Started", "Final 24-17", "Cancelled"
  /** spread line as shown right now: home line / away line (null = no market) */
  homeLine: number | null;
  awayLine: number | null;
  /** viewer's own pick */
  mine: { side: "home" | "away"; line: number | null; confidence: number | null; result: LegResult | null } | null;
}

export interface PropOptionView {
  selectionId: string;
  side: "over" | "under";
  line: number;
}
export interface PropMarketView {
  marketId: string;
  player: string;
  stat: string;
  propType: PropType;
  options: PropOptionView[];
}
export interface PropGameView {
  eventId: string;
  label: string;
  startsLabel: string;
  open: boolean;
  markets: PropMarketView[];
}

export interface PickLineView {
  label: string | null; // null = hidden until kickoff
  context: string;
  result: LegResult | null;
}
export interface PickHistoryView {
  userId: string;
  displayName: string;
  isSelf: boolean;
  picks: PickLineView[];
}

export interface StandingRowView {
  userId: string;
  displayName: string;
  isSelf: boolean;
  rank: number;
  score: number;
  detail: string;
}

export interface SurvivorRowView {
  userId: string;
  displayName: string;
  isSelf: boolean;
  status: "alive" | "eliminated" | "winner";
  note: string;
  rounds: { label: string; text: string; outcome: "survived" | "eliminated" | "pending" | "cancelled" }[];
}

export interface PoolPageView {
  id: string;
  name: string;
  kind: PoolKind;
  kindLabel: string;
  league: League;
  status: PoolStatus;
  statusLabel: string;
  windowLabel: string;
  visibilityLabel: string;
  groupName: string | null;
  signedIn: boolean;
  entered: boolean;
  confidence: boolean;
  /** why joining is closed, else null */
  joinBlocked: string | null;
  rules: string[];
  /** survivor: when entry / the first round's picks must be in */
  deadlineLabel: string | null;
  rounds: { key: string; label: string; games: number; selected: boolean }[];
  selectedRound: { key: string; label: string } | null;
  games: GameView[];
  // survivor
  survivor: {
    myStatus: "alive" | "eliminated" | "winner" | "not_entered";
    activeRoundLabel: string | null;
    activeRoundKey: string | null;
    usedTeams: string[];
    /** team name -> label of the round it was used in (e.g. "Week 2") */
    usedRounds: Record<string, string>;
    myEliminationNote: string | null;
    canPick: boolean;
    firstKickoffLabel: string | null;
    rows: SurvivorRowView[];
    winners: string[];
  } | null;
  // pick'em / props
  standings: StandingRowView[];
  roundStandings: StandingRowView[];
  propGames: PropGameView[];
  myPropPicks: string[];
  propLocked: boolean;
  propPayouts: { picks: number; points: number }[];
  history: PickHistoryView[];
  winnerNames: string[];
}

const RESULT_WORD: Record<LegResult, string> = { won: "Won", lost: "Lost", push: "Push", void: "Void" };
export const resultWord = (r: LegResult | null) => (r ? RESULT_WORD[r] : "Pending");

function rulesFor(kind: PoolKind, confidence: boolean): string[] {
  if (kind === "survivor") {
    return [
      "Each round, pick one team to win its game (straight up, no spread).",
      "You can never pick the same team twice. A cancelled game does not use up the team.",
      "A loss or a tie ends your run. A cancelled game means you survive.",
      "Picks lock when that game starts. Until then you can change them.",
      "The rule to know in advance: if you have no pick by the first kickoff of a round, you are out for that round, so make your pick early.",
      "Last survivor wins. If everyone left is out in the same round, they share the win.",
    ];
  }
  if (kind === "pickem") {
    return [
      "Pick a winner against the spread for every game in a round.",
      "The spread you see when you pick is locked in for that pick, even if the line moves.",
      "Each pick locks when its game starts. Missed games just score zero.",
      confidence
        ? "Confidence mode: give each pick a unique number from 1 to the number of games. A correct pick scores its number."
        : "Each correct pick scores 1 point. Pushes and cancelled games score 0.",
      "Standings are tracked for each round and cumulatively.",
    ];
  }
  return [
    `Build an entry of ${PROP_ENTRY_MIN}-${PROP_ENTRY_MAX} player over/unders for a round.`,
    "Every pick must hit to score; any miss is 0 points.",
    `Points by number of picks: ${Object.entries(PROP_PAYOUT_POINTS).map(([n, p]) => `${n} = ${p}`).join(", ")}.`,
    "A push or a player who does not play drops that pick and the entry pays at the next tier down.",
    "Your entry freezes when its first game starts. Ranked by total points over the pool.",
  ];
}

type Detail = PoolDetail;

function pickLabelOf(pool: Detail["pool"], p: Detail["picks"][number], game: { homeTeam: string; awayTeam: string } | undefined): string | null {
  if (p.hidden) return null;
  if (pool.kind === "survivor") return p.team ?? null;
  if (pool.kind === "pickem") {
    if (!game) return null;
    const team = p.side === "home" ? game.homeTeam : game.awayTeam;
    return `${team} ${p.line !== null ? formatLine(p.line, true) : ""}`.trim();
  }
  return p.propType && p.playerName ? propPickLabel({ playerName: p.playerName, propType: p.propType, side: p.side, line: p.line }) : null;
}

export async function getPoolPage(poolId: string, roundParam?: string | null): Promise<PoolPageView | null> {
  if (!idSchema.safeParse(poolId).success) return null;
  const viewer = await getViewer();
  const db = await getDbAfterTick();
  const now = new Date();
  const d = await getPoolDetail(db, poolId, viewer?.id ?? null, now);
  if (!d) return null;
  const { pool } = d;
  const confidence = !!pool.options.confidence;
  const names = new Map(d.entrants.map((e) => [e.userId, e.displayName]));
  const nameOf = (id: string) => names.get(id) ?? "Player";
  const eventsById = new Map(d.rounds.flatMap((r) => r.events).map((e) => [e.id, e]));
  const groupName = pool.groupId ? ((await db.select({ n: schema.groups.name }).from(schema.groups).where(eq(schema.groups.id, pool.groupId)))[0]?.n ?? null) : null;

  // Which round to show: ?round= if valid, the survivor's active round, else the current one.
  const wanted = roundParam && d.rounds.some((r) => r.key === roundParam) ? roundParam : null;
  const fallback = d.survivor?.activeRoundKey ?? currentRoundKey(d.rounds, now);
  const selectedKey = wanted ?? fallback;
  const selected = d.rounds.find((r) => r.key === selectedKey) ?? null;

  // Current spread lines for the selected round's games.
  const lines = new Map<string, { home: number | null; away: number | null }>();
  if (selected && pool.kind === "pickem") {
    const rows = await db
      .select({ eventId: schema.markets.eventId, side: schema.selections.side, line: schema.selections.line })
      .from(schema.markets)
      .innerJoin(schema.selections, eq(schema.selections.marketId, schema.markets.id))
      .where(and(inArray(schema.markets.eventId, selected.events.map((e) => e.id)), eq(schema.markets.type, "spread"), eq(schema.markets.status, "open")));
    for (const r of rows) {
      const cur = lines.get(r.eventId) ?? { home: null, away: null };
      if (r.side === "home") cur.home = r.line;
      if (r.side === "away") cur.away = r.line;
      lines.set(r.eventId, cur);
    }
  }
  const myPicks = d.picks.filter((p) => p.userId === viewer?.id);

  const games: GameView[] = (selected?.events ?? []).map((e) => {
    const open = isEventOpen(e, now);
    const mine = myPicks.find((p) => p.eventId === e.id && pool.kind !== "prop_pickem");
    const sel = pool.kind === "survivor" ? myPicks.find((p) => p.eventId === e.id) : mine;
    const l = lines.get(e.id);
    return {
      eventId: e.id,
      label: `${e.awayTeam} @ ${e.homeTeam}`,
      homeTeam: e.homeTeam,
      awayTeam: e.awayTeam,
      startsLabel: whenLabel(e.startsAt),
      open,
      statusText:
        e.status === "cancelled"
          ? "Cancelled"
          : e.status === "final"
            ? `Final ${e.awayScore}-${e.homeScore}`
            : open
              ? `Locks ${whenLabel(e.startsAt)}`
              : "Started - picks locked",
      homeLine: l?.home ?? null,
      awayLine: l?.away ?? null,
      mine: sel && (sel.side === "home" || sel.side === "away") ? { side: sel.side, line: sel.line, confidence: sel.confidence ?? null, result: sel.result ?? null } : null,
    };
  });

  const rowFrom = (r: { userId: string; rank: number; score: number; correct: number; graded: number }): StandingRowView => ({
    userId: r.userId,
    displayName: nameOf(r.userId),
    isSelf: r.userId === viewer?.id,
    rank: r.rank,
    score: r.score,
    detail: `${r.correct}/${r.graded} correct`,
  });

  // --- survivor
  let survivor: PoolPageView["survivor"] = null;
  if (d.survivor) {
    const me = d.survivor.entrants.find((e) => e.userId === viewer?.id);
    const active = d.survivor.activeRoundKey ? d.rounds.find((r) => r.key === d.survivor!.activeRoundKey) : null;
    const rows: SurvivorRowView[] = sortSurvivors(d.survivor.entrants).map((e) => ({
      userId: e.userId,
      displayName: nameOf(e.userId),
      isSelf: e.userId === viewer?.id,
      status: e.status,
      note: e.status === "eliminated" ? `Out in ${roundLabel(pool.league, e.eliminatedRound!)}: ${survivorReasonLabel(e.reason)}` : e.status === "winner" ? "Winner" : "Alive",
      rounds: e.history.map((h) => ({
        label: roundLabel(pool.league, h.roundKey),
        outcome: h.status,
        text:
          h.status === "pending" && !h.team
            ? e.userId === viewer?.id ? "No pick yet" : "Hidden until kickoff"
            : h.team ?? (h.reason === "no_pick" ? "No pick" : "Hidden until kickoff"),
      })),
    }));
    survivor = {
      myStatus: me ? me.status : "not_entered",
      activeRoundLabel: active ? roundLabel(pool.league, active.key) : null,
      activeRoundKey: active?.key ?? null,
      usedTeams: me ? me.history.filter((h) => h.roundKey !== active?.key && h.team && h.status !== "cancelled").map((h) => h.team!) : [],
      usedRounds: me ? Object.fromEntries(me.history.filter((h) => h.roundKey !== active?.key && h.team && h.status !== "cancelled").map((h) => [h.team!, roundLabel(pool.league, h.roundKey)])) : {},
      myEliminationNote: me?.status === "eliminated" ? `${survivorReasonLabel(me.reason)} (${roundLabel(pool.league, me.eliminatedRound!)})` : null,
      canPick: !!me && me.status === "alive" && !!active && pool.status !== "final",
      firstKickoffLabel: active?.firstStart ? whenLabel(active.firstStart) : null,
      rows,
      winners: d.survivor.winners.map(nameOf),
    };
  }

  // --- standings
  const standings: StandingRowView[] = d.pickem
    ? d.pickem.overall.map(rowFrom)
    : d.props
      ? d.props.overall.map((r) => ({
          userId: r.userId,
          displayName: nameOf(r.userId),
          isSelf: r.userId === viewer?.id,
          rank: r.rank,
          score: r.score,
          detail: `${r.correct} of ${r.entries} entries hit`,
        }))
      : [];
  const roundStandings = d.pickem && selected ? (d.pickem.byRound[selected.key] ?? []).map(rowFrom) : [];

  // --- prop board for the selected round
  const propGames: PropGameView[] = [];
  let myPropPicks: string[] = [];
  let propLocked = false;
  if (pool.kind === "prop_pickem" && selected) {
    const evIds = selected.events.map((e) => e.id);
    const ms = await db
      .select()
      .from(schema.markets)
      .where(and(inArray(schema.markets.eventId, evIds), eq(schema.markets.type, "player_prop"), eq(schema.markets.status, "open")))
      .orderBy(asc(schema.markets.playerName));
    const sels = ms.length
      ? await db.select().from(schema.selections).where(inArray(schema.selections.marketId, ms.map((m) => m.id)))
      : [];
    for (const e of selected.events) {
      propGames.push({
        eventId: e.id,
        label: `${e.awayTeam} @ ${e.homeTeam}`,
        startsLabel: whenLabel(e.startsAt),
        open: isEventOpen(e, now),
        markets: ms
          .filter((m) => m.eventId === e.id && m.propType && m.playerName)
          .map((m) => ({
            marketId: m.id,
            player: m.playerName!,
            stat: propName(m.propType!),
            propType: m.propType!,
            options: sels
              .filter((s) => s.marketId === m.id && (s.side === "over" || s.side === "under") && s.line !== null)
              .map((s) => ({ selectionId: s.id, side: s.side as "over" | "under", line: s.line! }))
              .sort((a, b) => (a.side === "over" ? -1 : 1) - (b.side === "over" ? -1 : 1)),
          }))
          .filter((m) => m.options.length === 2),
      });
    }
    const mineHere = myPicks.filter((p) => p.roundKey === selected.key);
    propLocked = mineHere.some((p) => !isEventOpen(eventsById.get(p.eventId) ?? { startsAt: new Date(0), status: "final" }, now));
    // Map my stored picks back to selection ids on the board (market + side).
    const byMarket = new Map(mineHere.map((p) => [p.slotKey.replace("market:", ""), p.side]));
    myPropPicks = propGames
      .flatMap((g) => g.markets)
      .flatMap((m) => m.options.filter((o) => byMarket.get(m.marketId) === o.side).map((o) => o.selectionId));
  }

  // --- pick history
  const history: PickHistoryView[] = [];
  const histPicks = pool.kind === "survivor" ? d.picks : d.picks.filter((p) => p.roundKey === selected?.key);
  for (const e of d.entrants) {
    const mine = histPicks.filter((p) => p.userId === e.userId).sort((a, b) => (eventsById.get(a.eventId)?.startsAt.getTime() ?? 0) - (eventsById.get(b.eventId)?.startsAt.getTime() ?? 0));
    if (mine.length === 0) continue;
    history.push({
      userId: e.userId,
      displayName: e.displayName,
      isSelf: e.userId === viewer?.id,
      picks: mine.map((p) => {
        const ev = eventsById.get(p.eventId);
        return {
          label: pickLabelOf(pool, p, ev),
          context: ev ? `${ev.awayTeam} @ ${ev.homeTeam}${pool.kind === "survivor" ? ` · ${roundLabel(pool.league, p.roundKey)}` : ""}` : "",
          result: p.result ?? null,
        };
      }),
    });
  }
  history.sort((a, b) => Number(b.isSelf) - Number(a.isSelf) || a.displayName.localeCompare(b.displayName));

  const joinBlocked = joinPoolError({ kind: pool.kind, status: pool.status, endsAt: pool.endsAt, rounds: d.rounds, now });
  const deadline = pool.kind === "survivor" ? survivorEntryDeadline(d.rounds) : null;
  const winnerNames =
    pool.status === "final"
      ? (await db.select({ userId: schema.poolEntries.userId }).from(schema.poolEntries).where(and(eq(schema.poolEntries.poolId, pool.id), eq(schema.poolEntries.won, true)))).map((r) => nameOf(r.userId))
      : [];

  return {
    id: pool.id,
    name: pool.name,
    kind: pool.kind,
    kindLabel: POOL_KIND_LABEL[pool.kind],
    league: pool.league,
    status: pool.status,
    statusLabel: STATUS_LABEL[pool.status],
    windowLabel: windowLabel(pool.startsAt, pool.endsAt),
    visibilityLabel: pool.visibility === "public" ? "Open to everyone" : "Group members only",
    groupName,
    signedIn: viewer !== null,
    entered: d.viewerEntered,
    confidence,
    joinBlocked,
    rules: rulesFor(pool.kind, confidence),
    deadlineLabel: deadline ? whenLabel(deadline) : null,
    rounds: d.rounds.map((r) => ({ key: r.key, label: roundLabel(pool.league, r.key), games: r.events.length, selected: r.key === selected?.key })),
    selectedRound: selected ? { key: selected.key, label: roundLabel(pool.league, selected.key) } : null,
    games,
    survivor,
    standings,
    roundStandings,
    propGames,
    myPropPicks,
    propLocked,
    propPayouts: Object.entries(PROP_PAYOUT_POINTS).map(([n, points]) => ({ picks: Number(n), points })),
    history,
    winnerNames,
  };
}
