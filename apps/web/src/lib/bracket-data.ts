// Data-access for bracket and league pages (ADR 0009). Server-only; view models are plain objects.
import "server-only";
import {
  BRACKET_MIN_ENTRANTS,
  bracketRoundName,
  bracketStartOptions,
  cadenceForLeague,
  leagueMonthOptions,
  leagueShape,
  playoffWindows,
  type League,
} from "@alg/core";
import {
  getBracketDetail,
  getBracketLinkForContest,
  getLeagueDetail,
  getLeagueLinkForContest,
  isGroupMember,
  listBracketsForUser,
  listGroupBrackets,
  listGroupLeagues,
  listLeaguesForUser,
  type BracketDetail,
  type BracketListItem,
  type LeagueDetail,
  type LeagueListItem,
} from "@alg/db";
import { getDbAfterTick } from "@/server/runtime";
import { getViewer } from "./data";
import { idSchema, inviteCodeSchema } from "./schemas";

const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", ...o });
const dayFmt = fmt({ weekday: "short", month: "short", day: "numeric" });
const shortFmt = fmt({ month: "short", day: "numeric" });
const monthFmt = fmt({ month: "long", year: "numeric" });

/** A window [start, end) as "Thu, Dec 17" or "Mon, Dec 21 - Sun, Dec 27" (end is exclusive). */
function windowLabel(start: Date, end: Date): string {
  const last = new Date(end.getTime() - 1);
  return dayFmt.format(start) === dayFmt.format(last) ? dayFmt.format(start) : `${dayFmt.format(start)} - ${dayFmt.format(last)}`;
}

export interface CompetitionCardView {
  kind: "bracket" | "league";
  id: string;
  href: string;
  name: string;
  /** e.g. "Group bracket · NBA · 8 players" */
  meta: string;
  status: string;
  statusLabel: string;
  joined: boolean;
  champion: string | null;
}

const STATUS_LABEL = { open: "Open to join", live: "Under way", final: "Finished", cancelled: "Cancelled" } as const;

function bracketCard(i: BracketListItem): CompetitionCardView {
  const b = i.bracket;
  return {
    kind: "bracket",
    id: b.id,
    href: `/brackets/${b.id}`,
    name: b.name,
    meta: `${b.visibility === "group" ? (i.groupName ?? "Group") : "Invite link"} · ${b.league} · ${i.entrants}/${b.maxEntrants} players`,
    status: b.status,
    statusLabel: b.status === "open" ? `Starts ${dayFmt.format(b.firstRoundStartsAt)}` : STATUS_LABEL[b.status],
    joined: i.entered,
    champion: i.championName,
  };
}

function leagueCard(i: LeagueListItem): CompetitionCardView {
  const l = i.league;
  return {
    kind: "league",
    id: l.id,
    href: `/leagues/${l.id}`,
    name: l.name,
    meta: `${i.groupName} · ${l.leagueFilter ?? "All leagues"} · ${i.members} ${i.members === 1 ? "member" : "members"}`,
    status: l.status,
    statusLabel: l.status === "open" ? `Starts ${dayFmt.format(l.startsAt)}` : STATUS_LABEL[l.status],
    joined: i.joined,
    champion: i.championName,
  };
}

export async function getGroupCompetitions(groupId: string, viewerId: string): Promise<{ brackets: CompetitionCardView[]; leagues: CompetitionCardView[] }> {
  const db = await getDbAfterTick();
  const [b, l] = await Promise.all([listGroupBrackets(db, groupId, viewerId), listGroupLeagues(db, groupId, viewerId)]);
  return { brackets: b.map(bracketCard), leagues: l.map(leagueCard) };
}

/** For the /play hub: the viewer's brackets and leagues (plus open ones in their groups). */
export async function getPlayCompetitions(): Promise<{ signedIn: boolean; items: CompetitionCardView[] }> {
  const viewer = await getViewer();
  if (!viewer) return { signedIn: false, items: [] };
  const db = await getDbAfterTick();
  const [b, l] = await Promise.all([listBracketsForUser(db, viewer.id, 12), listLeaguesForUser(db, viewer.id, 12)]);
  const rank = (c: CompetitionCardView) => (c.status === "live" ? 0 : c.status === "open" ? 1 : 2);
  const items = [...b.map(bracketCard), ...l.map(leagueCard)].sort((x, y) => rank(x) - rank(y)).slice(0, 12);
  return { signedIn: true, items };
}

// --- forms ---------------------------------------------------------------------------------

export interface BracketFormOptions {
  NBA: { value: string; label: string }[];
  NFL: { value: string; label: string }[];
}

export function getBracketFormOptions(now: Date = new Date()): BracketFormOptions {
  const opts = (league: League) =>
    bracketStartOptions(league, now).map((o) => ({
      value: o.startsAt.toISOString(),
      label: cadenceForLeague(league) === "daily" ? `${dayFmt.format(o.startsAt)} (one round a day)` : `Week of ${dayFmt.format(o.startsAt)} (one round a week)`,
    }));
  return { NBA: opts("NBA"), NFL: opts("NFL") };
}

export function getLeagueFormOptions(now: Date = new Date()): { monthId: string; label: string; weeks: number; startsLabel: string }[] {
  return leagueMonthOptions(now).map((o) => ({
    monthId: o.monthId,
    label: monthFmt.format(o.weeks[0]!.startsAt),
    weeks: o.weeks.length,
    startsLabel: dayFmt.format(o.weeks[0]!.startsAt),
  }));
}

// --- bracket page ----------------------------------------------------------------------------

export interface MatchSideView {
  name: string;
  seed: number | null;
  score: number | null;
  isSelf: boolean;
  won: boolean;
}

export interface MatchView {
  id: string;
  a: MatchSideView | null;
  b: MatchSideView | null;
  /** "Bye", "Waiting", "Starts Fri, Dec 18", "Live", "Final", "Won on seed" */
  stateLabel: string;
  href: string | null;
  isBye: boolean;
}

export interface RoundView {
  index: number;
  name: string;
  windowLabel: string;
  matches: MatchView[];
}

export interface BracketPageView {
  id: string;
  name: string;
  leagueLabel: string;
  cadenceLabel: string;
  status: "open" | "live" | "final" | "cancelled";
  statusLabel: string;
  visibility: "group" | "invite";
  groupId: string | null;
  groupName: string | null;
  creatorName: string | null;
  size: number;
  startsLabel: string;
  champion: string | null;
  rounds: RoundView[];
  entrants: { name: string; seed: number | null; rating: number | null; isSelf: boolean }[];
  /** Shown only to people who may share it (entrants of an invite bracket). */
  invitePath: string | null;
  viewer: { signedIn: boolean; entered: boolean; canJoin: boolean; canStart: boolean; startBlocker: string | null; inviteCode: string | null };
}

function toBracketPage(d: BracketDetail, viewerId: string | null, entered: boolean, canJoinGroup: boolean, code: string | null, now: Date): BracketPageView {
  const b = d.bracket;
  const rounds = b.rounds ?? 0;
  const byRound = new Map<number, BracketDetail["matches"]>();
  for (const m of d.matches) byRound.set(m.round, [...(byRound.get(m.round) ?? []), m]);
  const side = (u: BracketDetail["matches"][number]["userA"], score: number | null, winner: string | null): MatchSideView | null =>
    u ? { name: u.name, seed: u.seed, score, isSelf: u.id === viewerId, won: winner === u.id } : null;
  const roundViews: RoundView[] = [...byRound.entries()]
    .sort((x, y) => x[0] - y[0])
    .map(([index, ms]) => ({
      index,
      name: bracketRoundName(index, rounds),
      windowLabel: windowLabel(ms[0]!.windowStartsAt, ms[0]!.windowEndsAt),
      matches: ms.map((m) => {
        const decided = m.winnerUserId !== null;
        let stateLabel = "Waiting for earlier rounds";
        if (m.bye) stateLabel = "Bye";
        else if (decided) stateLabel = m.decidedBy === "seed" ? "Draw: higher seed advances" : "Final";
        else if (m.contestId) stateLabel = m.contestStatus === "live" || m.contestStatus === "open" ? (now >= m.windowStartsAt ? "Live" : `Starts ${dayFmt.format(m.windowStartsAt)}`) : "Settling bets";
        else if (m.userA && m.userB) stateLabel = `Starts ${dayFmt.format(m.windowStartsAt)}`;
        return {
          id: m.id,
          a: side(m.userA, m.scoreA, m.winnerUserId),
          b: side(m.userB, m.scoreB, m.winnerUserId),
          stateLabel,
          href: m.contestId ? `/contests/${m.contestId}` : null,
          isBye: m.bye,
        };
      }),
    }));
  const isCreator = viewerId !== null && b.createdBy === viewerId;
  const open = b.status === "open" && now < b.firstRoundStartsAt;
  const full = d.entrants.length >= b.maxEntrants;
  const canJoin = viewerId !== null && open && !entered && !full && (b.visibility === "group" ? canJoinGroup : code === b.inviteCode);
  const canStart = isCreator && open && d.entrants.length >= BRACKET_MIN_ENTRANTS;
  return {
    id: b.id,
    name: b.name,
    leagueLabel: b.league,
    cadenceLabel: b.cadence === "daily" ? "One round a day" : "One round a week",
    status: b.status,
    statusLabel: STATUS_LABEL[b.status],
    visibility: b.visibility,
    groupId: b.groupId,
    groupName: d.groupName,
    creatorName: d.creatorName,
    size: b.maxEntrants,
    startsLabel: dayFmt.format(b.firstRoundStartsAt),
    champion: d.championName,
    rounds: roundViews,
    entrants: d.entrants.map((e) => ({ name: e.displayName, seed: e.seed, rating: e.rating, isSelf: e.userId === viewerId })),
    invitePath: b.visibility === "invite" && entered ? `/brackets/${b.id}?invite=${b.inviteCode}` : null,
    viewer: {
      signedIn: viewerId !== null,
      entered,
      canJoin,
      canStart,
      startBlocker: isCreator && open && !canStart ? `Needs ${BRACKET_MIN_ENTRANTS - d.entrants.length} more ${BRACKET_MIN_ENTRANTS - d.entrants.length === 1 ? "player" : "players"} to start.` : null,
      inviteCode: b.visibility === "invite" ? code : null,
    },
  };
}

/** null when it does not exist or the viewer may not see it (group brackets are for members). */
export async function getBracketPage(id: string, rawInvite?: string): Promise<BracketPageView | null> {
  if (!idSchema.safeParse(id).success) return null;
  const viewer = await getViewer();
  const db = await getDbAfterTick();
  const d = await getBracketDetail(db, id);
  if (!d) return null;
  const viewerId = viewer?.id ?? null;
  const member = viewerId !== null && d.bracket.groupId !== null && (await isGroupMember(db, d.bracket.groupId, viewerId));
  const entered = viewerId !== null && d.entrants.some((e) => e.userId === viewerId);
  if (d.bracket.visibility === "group" && !member && !entered) return null;
  const parsed = rawInvite ? inviteCodeSchema.safeParse(rawInvite) : null;
  const code = parsed?.success ? parsed.data : null;
  return toBracketPage(d, viewerId, entered, member, code, new Date());
}

// --- league page -----------------------------------------------------------------------------

export interface LeagueMatchView {
  id: string;
  a: MatchSideView | null;
  b: MatchSideView | null;
  stateLabel: string;
  href: string | null;
  isBye: boolean;
  /** involves the viewer */
  mine: boolean;
}

export interface LeagueWeekView {
  label: string;
  windowLabel: string;
  stage: "regular" | "playoffs";
  current: boolean;
  matches: LeagueMatchView[];
}

export interface LeagueStandingView {
  rank: number;
  name: string;
  wins: number;
  losses: number;
  draws: number;
  profit: number;
  isSelf: boolean;
  /** In the top four of a league with playoffs. */
  playoffSpot: boolean;
}

export interface LeaguePageView {
  id: string;
  name: string;
  status: "open" | "live" | "final" | "cancelled";
  statusLabel: string;
  groupId: string;
  groupName: string;
  filterLabel: string;
  monthLabel: string;
  startsLabel: string;
  weeks: number;
  playoffs: boolean | null;
  champion: string | null;
  members: { name: string; isSelf: boolean }[];
  standings: LeagueStandingView[];
  schedule: LeagueWeekView[];
  thisWeek: { label: string; match: LeagueMatchView } | null;
  viewer: { signedIn: boolean; groupMember: boolean; joined: boolean; canJoin: boolean; canLeave: boolean };
}

function toLeaguePage(d: LeagueDetail, viewerId: string | null, groupMember: boolean, now: Date): LeaguePageView {
  const l = d.league;
  const joined = viewerId !== null && d.members.some((m) => m.userId === viewerId);
  const side = (u: LeagueDetail["matches"][number]["userA"], score: number | null, winner: string | null, resolved: boolean): MatchSideView | null =>
    u ? { name: u.name, seed: u.seed, score, isSelf: u.id === viewerId, won: resolved && winner === u.id } : null;
  const toMatch = (m: LeagueDetail["matches"][number]): LeagueMatchView => {
    let stateLabel = "Not started";
    if (m.bye) stateLabel = "Bye week";
    else if (m.resolved) stateLabel = m.winnerUserId ? "Final" : "Draw";
    else if (m.contestId) stateLabel = m.contestStatus === "live" || m.contestStatus === "open" ? "Live" : "Settling bets";
    else stateLabel = `Starts ${dayFmt.format(m.windowStartsAt)}`;
    return {
      id: m.id,
      a: side(m.userA, m.scoreA, m.winnerUserId, m.resolved),
      b: side(m.userB, m.scoreB, m.winnerUserId, m.resolved),
      stateLabel,
      href: m.contestId ? `/contests/${m.contestId}` : null,
      isBye: m.bye,
      mine: viewerId !== null && (m.userA?.id === viewerId || m.userB?.id === viewerId),
    };
  };
  // Group matches by week index; playoff matches share the last week.
  const weeks = new Map<number, LeagueDetail["matches"]>();
  for (const m of d.matches) weeks.set(m.week, [...(weeks.get(m.week) ?? []), m]);
  const shape = leagueShape(Math.max(d.members.length, 2), l.weeks);
  const schedule: LeagueWeekView[] = d.mondays.map((monday, w) => {
    const ms = weeks.get(w) ?? [];
    const isPlayoffWeek = (l.playoffs ?? (l.status === "open" ? shape.playoffs && d.members.length >= 4 : false)) && w === d.mondays.length - 1;
    const start = ms[0]?.windowStartsAt ?? new Date(`${monday}T12:00:00Z`);
    const startOfWeek = isPlayoffWeek ? playoffWindows(monday).semi.startsAt : start;
    const weekEnd = new Date(startOfWeek.getTime() + 7 * 86_400_000);
    return {
      label: isPlayoffWeek ? "Playoffs" : `Week ${w + 1}`,
      windowLabel: `${shortFmt.format(startOfWeek)} - ${shortFmt.format(new Date(weekEnd.getTime() - 1))}`,
      stage: isPlayoffWeek ? "playoffs" : "regular",
      current: l.status === "live" && ms.length > 0 && ms.some((m) => m.windowStartsAt <= now && m.windowEndsAt > now),
      matches: ms.map(toMatch),
    };
  });
  const cur = schedule.find((w) => w.current) ?? schedule.find((w) => w.matches.some((m) => !m.stateLabel.startsWith("Final") && m.stateLabel !== "Draw"));
  const mine = cur?.matches.find((m) => m.mine) ?? null;
  const ranked = l.lockedAt !== null;
  return {
    id: l.id,
    name: l.name,
    status: l.status,
    statusLabel: STATUS_LABEL[l.status],
    groupId: l.groupId,
    groupName: d.groupName,
    filterLabel: l.leagueFilter ?? "All leagues",
    monthLabel: monthFmt.format(new Date(`${l.monthId}-15T12:00:00Z`)),
    startsLabel: dayFmt.format(l.startsAt),
    weeks: l.weeks,
    playoffs: l.playoffs,
    champion: d.championName,
    members: d.members.map((m) => ({ name: m.displayName, isSelf: m.userId === viewerId })),
    standings: d.standings.map((s) => ({
      rank: s.rank,
      name: s.displayName,
      wins: s.wins,
      losses: s.losses,
      draws: s.draws,
      profit: s.profit,
      isSelf: s.userId === viewerId,
      playoffSpot: ranked && l.playoffs === true && s.rank <= 4,
    })),
    schedule,
    thisWeek: cur && mine ? { label: cur.label, match: mine } : null,
    viewer: {
      signedIn: viewerId !== null,
      groupMember,
      joined,
      canJoin: viewerId !== null && groupMember && !joined && l.status === "open" && now < l.startsAt,
      canLeave: joined && l.status === "open" && now < l.startsAt && l.createdBy !== viewerId,
    },
  };
}

/** Leagues are for the group's members only. */
export async function getLeaguePage(id: string): Promise<LeaguePageView | null> {
  if (!idSchema.safeParse(id).success) return null;
  const viewer = await getViewer();
  if (!viewer) return null;
  const db = await getDbAfterTick();
  const d = await getLeagueDetail(db, id);
  if (!d) return null;
  if (!(await isGroupMember(db, d.league.groupId, viewer.id))) return null;
  return toLeaguePage(d, viewer.id, true, new Date());
}

/** Breadcrumb for a duel that is a bracket match or league matchup. */
export async function getContestParent(contestId: string): Promise<{ href: string; label: string } | null> {
  const db = await getDbAfterTick();
  const b = await getBracketLinkForContest(db, contestId);
  if (b) return { href: `/brackets/${b.bracketId}`, label: `${b.name} · ${b.roundLabel}` };
  const l = await getLeagueLinkForContest(db, contestId);
  if (l) return { href: `/leagues/${l.leagueId}`, label: `${l.name} · ${l.label}` };
  return null;
}
