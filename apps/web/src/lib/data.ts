// Data-access layer used by pages. Server-only: reads the database and the Better Auth session.
import "server-only";
import { eq } from "drizzle-orm";
import { cache } from "react";
import { headers } from "next/headers";
import {
  LEADERBOARD_MIN_SETTLED_BETS,
  WEEKLY_MIN_SETTLED_BETS,
  dayIdFor,
  isPickVisible,
  propName,
  propPickLabel,
  rankPeriodScores,
  rankStandings,
  weekBounds,
  seasonBounds,
  seasonIdFor,
  tierForRating,
  type League,
  type Market,
  type SportEvent,
} from "@alg/core";
import {
  getContestStandings,
  getContestWithEntrants,
  getDuelRating,
  listBettableContests,
  listContestBets,
  listContestsForUser,
  listGroupTournaments,
  listIncomingChallenges,
  listLobbyTournaments,
  listOpenChallenges,
  listTournamentFinishes,
  type ChallengeRow,
  type Contest,
  type ContestListItem,
  countReferrals,
  getBetRecord,
  getBetWithLegs,
  getEventsByIds,
  getGroup,
  getGroupByInviteCode,
  getGroupLeaderboardRows,
  getLeaderboardRows,
  getPeriodLeaderboardRows,
  getUserByDisplayName,
  getWalletForDay,
  isGroupMember,
  schema,
  listBetsForUser,
  listCommonGroups,
  listGroupsForUser,
  listSettledBetsForUser,
  listUpcomingEvents,
  type BetWithLegs,
  type Db,
  type EventWithMarkets,
  type LeaderboardRow as DbLeaderboardRow,
} from "@alg/db";
import { getAuth } from "@/server/auth";
import { getReadyDb } from "@/server/db";
import { getDbAfterTick } from "@/server/runtime";
import { POLICIES, limitByIp } from "@/server/rate-limit";
import { formatLine } from "./odds-math";
import { idSchema, inviteCodeSchema } from "./schemas";
import { DISPLAY_NAME_RE } from "./validation";
import type {
  BetView,
  ChallengeView,
  ContestBetView,
  ContestPageView,
  ContestSummaryView,
  DuelCardView,
  DuelsHubView,
  SlipWalletOption,
  TournamentLobbyView,
  BoardGame,
  BoardLeague,
  GroupPageView,
  GroupSummaryView,
  JoinPreview,
  LeaderboardLeague,
  LeaderboardPeriod,
  LeaderboardView,
  ProfileView,
  SharedBetView,
  WalletView,
} from "./types";

const dayFmt = new Intl.DateTimeFormat("en-US", {
  weekday: "long",
  month: "short",
  day: "numeric",
  timeZone: "America/New_York",
});
const monthFmt = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "America/New_York" });

const seasonLabel = (now: Date) => monthFmt.format(seasonBounds(seasonIdFor(now)).start);

export interface Viewer {
  id: string;
  displayName: string;
}

/** The signed-in user, or null. Makes the calling page dynamic (reads request headers). */
export const getViewer = cache(async (): Promise<Viewer | null> => {
  const h = await headers(); // first: opts the page into dynamic rendering
  await getReadyDb();
  const session = await getAuth().api.getSession({ headers: h });
  if (!session) return null;
  const u = session.user as { id: string; name: string; displayName?: string };
  return { id: u.id, displayName: u.displayName ?? u.name };
});

function toGame(e: EventWithMarkets): BoardGame {
  const event: SportEvent = {
    id: e.id,
    league: e.league,
    homeTeam: e.homeTeam,
    awayTeam: e.awayTeam,
    startsAt: e.startsAt,
    status: e.status,
    homeScore: e.homeScore,
    awayScore: e.awayScore,
  };
  const markets: Market[] = e.markets.map((m) => ({
    id: m.id,
    eventId: m.eventId,
    type: m.type,
    status: m.status,
    propType: m.propType,
    playerName: m.playerName,
    selections: m.selections.map((s) => ({
      id: s.id,
      marketId: s.marketId,
      side: s.side,
      americanOdds: s.americanOdds,
      line: s.line,
    })),
  }));
  return { event, markets };
}

export async function getUpcomingBoard(): Promise<BoardLeague[]> {
  const db = await getDbAfterTick();
  const rows = await listUpcomingEvents(db, { now: new Date(), limit: 80 });
  const leagues = new Map<string, BoardLeague>();
  for (const row of rows) {
    const game = toGame(row);
    const { event } = game;
    let league = leagues.get(event.league);
    if (!league) {
      league = { league: event.league, days: [] };
      leagues.set(event.league, league);
    }
    const dateLabel = dayFmt.format(event.startsAt);
    let day = league.days.find((d) => d.dateLabel === dateLabel);
    if (!day) {
      day = { dateLabel, games: [] };
      league.days.push(day);
    }
    day.games.push(game);
  }
  return [...leagues.values()];
}

/** Turns stored bets into display models (labels from the stored events). */
async function toBetViews(db: Db, bets: BetWithLegs[]): Promise<BetView[]> {
  const eventRows = await getEventsByIds(db, [...new Set(bets.flatMap((b) => b.legs.map((l) => l.eventId)))]);
  const eventById = new Map(eventRows.map((e) => [e.id, e]));
  return bets.map((b) => ({
    id: b.id,
    placedAt: b.placedAt,
    stake: b.stake,
    potentialPayout: b.potentialPayout,
    status: b.status,
    payout: b.payout,
    legs: b.legs.map((l) => {
      const ev = eventById.get(l.eventId);
      const team = l.side === "home" ? ev?.homeTeam : ev?.awayTeam;
      const line = l.line;
      const isProp = l.marketType === "player_prop" && l.propType && l.playerName;
      const pickLabel = isProp
        ? propPickLabel({ playerName: l.playerName!, propType: l.propType!, side: l.side, line })
        : l.marketType === "moneyline"
          ? (team ?? l.side)
          : l.marketType === "spread"
            ? `${team ?? l.side} ${line === null ? "" : formatLine(line, true)}`.trim()
            : `${l.side === "over" ? "Over" : "Under"} ${line ?? ""}`.trim();
      return {
        eventLabel: ev ? `${ev.awayTeam} @ ${ev.homeTeam}` : l.eventId,
        pickLabel,
        marketLabel: isProp
          ? `Player prop \u00b7 ${propName(l.propType!)}`
          : l.marketType === "moneyline"
            ? "Moneyline"
            : l.marketType === "spread"
              ? "Spread"
              : "Total",
        americanOdds: l.americanOdds,
        result: l.result ?? "open",
      };
    }),
  }));
}

export async function getMyBets(): Promise<BetView[]> {
  const viewer = await getViewer();
  if (!viewer) return [];
  const db = await getDbAfterTick();
  return toBetViews(db, await listBetsForUser(db, viewer.id, seasonIdFor(new Date())));
}

function buildLeaderboard(dbRows: DbLeaderboardRow[], now: Date): LeaderboardView {
  const rows = rankStandings(dbRows);
  const view = (r: (typeof rows)[number]) => ({
    userId: r.userId,
    displayName: r.displayName,
    balance: r.balance,
    openStakes: r.openStakes,
    granted: r.granted,
    profit: r.profit,
    settledBets: r.settledBets,
    rank: r.rank,
  });
  return {
    seasonLabel: seasonLabel(now),
    period: "season",
    league: "all",
    weekLabel: null,
    ranked: rows.filter((r) => r.eligible).map(view),
    unranked: rows.filter((r) => !r.eligible).map(view),
    minSettledBets: LEADERBOARD_MIN_SETTLED_BETS,
  };
}

const weekFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" });

/**
 * Season board (default), or a weekly (Mon-Sun, New York) and/or per-league view of it.
 * Weekly and league views rank realized profit on settled bets; see ADR 0002, addendum.
 */
export async function getLeaderboard(
  opts: { period?: LeaderboardPeriod; league?: LeaderboardLeague } = {},
): Promise<LeaderboardView> {
  const period = opts.period ?? "season";
  const league = opts.league ?? "all";
  const db = await getDbAfterTick();
  const now = new Date();
  const seasonId = seasonIdFor(now);
  if (period === "season" && league === "all") return buildLeaderboard(await getLeaderboardRows(db, seasonId), now);

  const week = period === "week" ? weekBounds(now) : null;
  const rows = await getPeriodLeaderboardRows(db, seasonId, {
    settledFrom: week?.start,
    settledTo: week?.end,
    league: league === "all" ? undefined : league,
  });
  const minSettledBets = week ? WEEKLY_MIN_SETTLED_BETS : LEADERBOARD_MIN_SETTLED_BETS;
  const standings = rankPeriodScores(rows, minSettledBets);
  const view = (r: (typeof standings)[number]) => ({
    userId: r.userId,
    displayName: r.displayName,
    profit: r.profit,
    settledBets: r.settledBets,
    rank: r.rank,
  });
  return {
    seasonLabel: seasonLabel(now),
    period,
    league,
    weekLabel: week ? `${weekFmt.format(week.start)} \u2013 ${weekFmt.format(new Date(week.end.getTime() - 1))}` : null,
    ranked: standings.filter((r) => r.eligible).map(view),
    unranked: standings.filter((r) => !r.eligible).map(view),
    minSettledBets,
  };
}

// ---------------------------------------------------------------------------
// Groups
// ---------------------------------------------------------------------------

export async function getMyGroups(): Promise<GroupSummaryView[]> {
  const viewer = await getViewer();
  if (!viewer) return [];
  const db = await getReadyDb();
  return (await listGroupsForUser(db, viewer.id)).map((g) => ({ id: g.id, name: g.name, memberCount: g.memberCount }));
}

/** A group's page data; null unless the viewer is a member (groups are private). */
export async function getGroupPage(groupId: string): Promise<GroupPageView | null> {
  if (!idSchema.safeParse(groupId).success) return null;
  const viewer = await getViewer();
  if (!viewer) return null;
  const db = await getDbAfterTick();
  const group = await getGroup(db, groupId);
  if (!group || !group.members.some((m) => m.userId === viewer.id)) return null;
  const now = new Date();
  return {
    id: group.id,
    name: group.name,
    inviteCode: group.inviteCode,
    isOwner: group.ownerId === viewer.id,
    ownerName: group.members.find((m) => m.userId === group.ownerId)?.displayName ?? "",
    members: group.members.map((m) => ({ userId: m.userId, displayName: m.displayName, isOwner: m.userId === group.ownerId })),
    leaderboard: buildLeaderboard(await getGroupLeaderboardRows(db, group.id, seasonIdFor(now)), now),
    tournaments: (await listGroupTournaments(db, group.id)).map((i) => toSummary(i, viewer.id, group.name)),
  };
}

export async function getJoinPreview(code: string): Promise<JoinPreview | null> {
  const parsedCode = inviteCodeSchema.safeParse(code);
  if (!parsedCode.success) return null;
  code = parsedCode.data;
  // Throttle invite-code guessing by IP.
  if (!(await limitByIp(POLICIES.joinPreview))) return null;
  const viewer = await getViewer();
  const db = await getReadyDb();
  const group = await getGroupByInviteCode(db, code);
  if (!group) return null;
  const detail = await getGroup(db, group.id);
  return {
    groupId: group.id,
    name: group.name,
    inviteCode: group.inviteCode,
    memberCount: detail?.members.length ?? 0,
    ownerName: detail?.members.find((m) => m.userId === group.ownerId)?.displayName ?? "",
    signedIn: viewer !== null,
    alreadyMember: viewer ? await isGroupMember(db, group.id, viewer.id) : false,
  };
}

// ---------------------------------------------------------------------------
// Profiles & shared bets
// ---------------------------------------------------------------------------

export async function getProfile(displayName: string): Promise<ProfileView | null> {
  if (!DISPLAY_NAME_RE.test(displayName)) return null;
  const viewer = await getViewer();
  const db = await getDbAfterTick();
  const u = await getUserByDisplayName(db, displayName);
  if (!u) return null;
  const now = new Date();
  const standings = rankStandings(await getLeaderboardRows(db, seasonIdFor(now)));
  const mine = standings.find((r) => r.userId === u.id);
  const isSelf = viewer?.id === u.id;
  const [record, settled, common, friends, rating, finishes] = await Promise.all([
    getBetRecord(db, u.id),
    listSettledBetsForUser(db, u.id, 20),
    viewer && !isSelf ? listCommonGroups(db, viewer.id, u.id) : Promise.resolve([]),
    isSelf ? countReferrals(db, u.id) : Promise.resolve(null),
    getDuelRating(db, u.id),
    listTournamentFinishes(db, u.id, 8),
  ]);
  return {
    displayName: u.displayName,
    isSelf,
    seasonLabel: seasonLabel(now),
    profit: mine ? mine.profit : null,
    rank: mine ? mine.rank : null,
    seasonSettledBets: mine ? mine.settledBets : 0,
    record,
    recent: await toBetViews(db, settled),
    commonGroups: common.map((g) => ({ id: g.id, name: g.name })),
    friendsBroughtIn: friends,
    signedIn: viewer !== null,
    duel: { rating: rating.rating, tier: tierForRating(rating.rating), wins: rating.wins, losses: rating.losses, draws: rating.draws },
    tournamentFinishes: finishes.map((f) => ({ contestId: f.contestId, name: f.name, finalRank: f.finalRank, entrants: f.entrants })),
  };
}

/** A bet for the public share page: visible once settled, or to its owner at any time. */
export async function getSharedBet(betId: string): Promise<SharedBetView | null> {
  if (!idSchema.safeParse(betId).success) return null;
  const viewer = await getViewer();
  const db = await getDbAfterTick();
  const bet = await getBetWithLegs(db, betId);
  if (!bet) return null;
  const isOwner = viewer?.id === bet.userId;
  if (bet.status === "open" && !isOwner) return null;
  const owner = await db
    .select({ displayName: schema.user.displayName })
    .from(schema.user)
    .where(eq(schema.user.id, bet.userId))
    .limit(1);
  const [view] = await toBetViews(db, [bet]);
  return { bet: view!, bettorName: owner[0]?.displayName ?? "A player", isOwner };
}

/** Balance for the signed-in user (credits any owed daily allowance); null when signed out. */
export async function getWallet(): Promise<WalletView | null> {
  const viewer = await getViewer();
  if (!viewer) return null;
  const db = await getReadyDb();
  const now = new Date();
  const wallet = await getWalletForDay(db, viewer.id, seasonIdFor(now), dayIdFor(now));
  return { balance: wallet.balance, seasonLabel: seasonLabel(now) };
}

// ---------------------------------------------------------------------------
// Contests (ADR 0005)
// ---------------------------------------------------------------------------

const whenFmt = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "America/New_York",
});

/** Windows end exclusive at e.g. Mon 12:00 AM; people read that as "Sun 11:59 PM". */
const lastMinute = (endsAt: Date) => whenFmt.format(new Date(endsAt.getTime() - 60_000));
const leaguesLabelOf = (leagues: League[] | null) => (leagues && leagues.length > 0 ? leagues.join(" \u00b7 ") : "All leagues");
const windowLabelOf = (c: Contest) => `${whenFmt.format(c.startsAt)} \u2013 ${lastMinute(c.endsAt)} ET`;

function toSummary(item: ContestListItem, viewerId: string | null, groupName: string | null = null): ContestSummaryView {
  const c = item.contest;
  return {
    id: c.id,
    kind: c.kind,
    name: c.name,
    status: c.status,
    leaguesLabel: leaguesLabelOf(c.leagues),
    windowLabel: windowLabelOf(c),
    endsLabel: `ends ${lastMinute(c.endsAt)} ET`,
    entrants: item.entrants.length,
    joined: viewerId !== null && item.entrants.some((e) => e.userId === viewerId),
    featured: c.systemKey !== null,
    groupName,
  };
}

async function groupNames(db: Db, items: ContestListItem[]): Promise<Map<string, string>> {
  const ids = [...new Set(items.map((i) => i.contest.groupId).filter((g): g is string => !!g))];
  const out = new Map<string, string>();
  for (const id of ids) {
    const g = await getGroup(db, id);
    if (g) out.set(id, g.name);
  }
  return out;
}

export async function getTournamentLobby(): Promise<TournamentLobbyView> {
  const viewer = await getViewer();
  const db = await getDbAfterTick();
  const lobby = await listLobbyTournaments(db, viewer?.id ?? null);
  const names = await groupNames(db, lobby);
  const sum = (i: ContestListItem) => toSummary(i, viewer?.id ?? null, i.contest.groupId ? (names.get(i.contest.groupId) ?? null) : null);
  const mine = viewer ? (await listContestsForUser(db, viewer.id, 30)).filter((i) => i.contest.kind === "tournament") : [];
  const mineNames = await groupNames(db, mine);
  return {
    featured: lobby.filter((i) => i.contest.systemKey !== null).map(sum),
    group: lobby.filter((i) => i.contest.systemKey === null).map(sum),
    mine: mine.map((i) => toSummary(i, viewer?.id ?? null, i.contest.groupId ? (mineNames.get(i.contest.groupId) ?? null) : null)),
    signedIn: viewer !== null,
  };
}

function toChallenge(r: ChallengeRow, invitedName: string | null): ChallengeView {
  return {
    id: r.contest.id,
    name: r.contest.name,
    challengerName: r.challengerName,
    challengerRating: r.challengerRating,
    challengerTier: tierForRating(r.challengerRating),
    windowLabel: windowLabelOf(r.contest),
    leaguesLabel: leaguesLabelOf(r.contest.leagues),
    openChallenge: r.contest.invitedUserId === null,
    invitedName,
  };
}

/** The signed-in player's duels hub; null when signed out. */
export async function getDuelsHub(): Promise<DuelsHubView | null> {
  const viewer = await getViewer();
  if (!viewer) return null;
  const db = await getDbAfterTick();
  const now = new Date();
  const [rating, mineAll, incoming, open] = await Promise.all([
    getDuelRating(db, viewer.id),
    listContestsForUser(db, viewer.id, 60),
    listIncomingChallenges(db, viewer.id, now),
    listOpenChallenges(db, viewer.id, now),
  ]);
  const duels = mineAll.filter((i) => i.contest.kind === "duel");

  const card = async (item: ContestListItem): Promise<DuelCardView> => {
    const c = item.contest;
    const standings = c.status === "pending" || c.status === "cancelled" ? [] : await getContestStandings(db, c.id);
    const me = standings.find((s) => s.userId === viewer.id);
    const them = standings.find((s) => s.userId !== viewer.id);
    const other = item.entrants.find((e) => e.userId !== viewer.id);
    return {
      id: c.id,
      name: c.name,
      status: c.status,
      windowLabel: windowLabelOf(c),
      endsLabel: `ends ${lastMinute(c.endsAt)} ET`,
      leaguesLabel: leaguesLabelOf(c.leagues),
      me: { displayName: viewer.displayName, score: me?.score ?? c.bankroll },
      opponent: other ? { displayName: other.displayName, score: them?.score ?? c.bankroll } : null,
      outcome: c.status !== "final" ? null : c.winnerUserId === null ? "Draw" : c.winnerUserId === viewer.id ? "Won" : "Lost",
      ratingChange: me?.ratingBefore != null && me.ratingAfter != null ? me.ratingAfter - me.ratingBefore : null,
    };
  };

  const waitingRows = duels.filter((i) => i.contest.status === "pending" && i.contest.createdBy === viewer.id && i.contest.startsAt > now);
  const waiting: ChallengeView[] = [];
  for (const i of waitingRows) {
    let invitedName: string | null = null;
    if (i.contest.invitedUserId) {
      invitedName = (await db.select({ n: schema.user.displayName }).from(schema.user).where(eq(schema.user.id, i.contest.invitedUserId)))[0]?.n ?? null;
    }
    waiting.push(toChallenge({ contest: i.contest, challengerId: viewer.id, challengerName: viewer.displayName, challengerRating: rating.rating }, invitedName));
  }

  return {
    rating: rating.rating,
    tier: tierForRating(rating.rating),
    record: { wins: rating.wins, losses: rating.losses, draws: rating.draws },
    active: await Promise.all(duels.filter((i) => i.contest.status === "open" || i.contest.status === "live").map(card)),
    incoming: incoming.map((r) => toChallenge(r, viewer.displayName)),
    waiting,
    open: open.map((r) => toChallenge(r, null)),
    recent: await Promise.all(duels.filter((i) => i.contest.status === "final").slice(0, 5).map(card)),
  };
}

/**
 * Contest detail. Null when the contest does not exist or the viewer may not see it. Other players'
 * open bets are masked server-side until each leg's event has started; your own are always shown.
 */
export async function getContestPage(contestId: string): Promise<ContestPageView | null> {
  if (!idSchema.safeParse(contestId).success) return null;
  const viewer = await getViewer();
  const db = await getDbAfterTick();
  const item = await getContestWithEntrants(db, contestId);
  if (!item) return null;
  const c = item.contest;
  const viewerId = viewer?.id ?? null;
  const entered = viewerId !== null && item.entrants.some((e) => e.userId === viewerId);
  const group = c.groupId ? await getGroup(db, c.groupId) : null;
  const isGroupMember = !!group && viewerId !== null && group.members.some((m) => m.userId === viewerId);
  const allowed =
    c.visibility === "public" ||
    entered ||
    (viewerId !== null && (c.invitedUserId === viewerId || c.createdBy === viewerId)) ||
    (c.visibility === "group" && isGroupMember);
  if (!allowed) return null;

  const now = new Date();
  const standings = await getContestStandings(db, c.id);
  const rawBets = c.status === "pending" || c.status === "cancelled" ? [] : await listContestBets(db, c.id);
  const views = await toBetViews(db, rawBets);
  const eventRows = await getEventsByIds(db, [...new Set(rawBets.flatMap((b) => b.legs.map((l) => l.eventId)))]);
  const startOf = new Map(eventRows.map((e) => [e.id, e.startsAt]));
  const nameOf = new Map(standings.map((s) => [s.userId, s.displayName]));

  const bets: ContestBetView[] = rawBets.map((b, i) => {
    const v = views[i]!;
    const isSelf = b.userId === viewerId;
    let anyHidden = false;
    const legs = b.legs.map((l, j) => {
      const open = v.legs[j]!;
      if (isPickVisible({ isOwner: isSelf, betStatus: b.status, eventStartsAt: startOf.get(l.eventId) ?? null, now })) {
        return { hidden: false, ...open };
      }
      anyHidden = true;
      return { hidden: true, eventLabel: "", pickLabel: "", marketLabel: "", americanOdds: null, result: "open" as const };
    });
    return {
      id: b.id,
      userId: b.userId,
      displayName: nameOf.get(b.userId) ?? "Player",
      isSelf,
      placedAt: b.placedAt,
      stake: b.stake,
      status: b.status,
      payout: b.payout,
      potentialPayout: anyHidden ? null : b.potentialPayout,
      legs,
    };
  });

  const createdBy = c.createdBy ? await db.select({ n: schema.user.displayName }).from(schema.user).where(eq(schema.user.id, c.createdBy)) : [];
  const invited = c.invitedUserId ? await db.select({ n: schema.user.displayName }).from(schema.user).where(eq(schema.user.id, c.invitedUserId)) : [];
  const live = c.status === "open" || c.status === "live";
  const joinable = c.kind === "tournament" && live && now < c.endsAt && !entered && (c.visibility === "public" || (c.visibility === "group" && isGroupMember));
  const pending = c.kind === "duel" && c.status === "pending" && now < c.startsAt;
  const winner = c.winnerUserId ? (nameOf.get(c.winnerUserId) ?? null) : null;

  return {
    ...toSummary(item, viewerId, group?.name ?? null),
    bankroll: c.bankroll,
    visibilityLabel: c.visibility === "public" ? (c.kind === "duel" ? "Open challenge" : "Open to everyone") : c.visibility === "group" ? "Group only" : "Invite only",
    groupId: c.groupId,
    createdByName: createdBy[0]?.n ?? null,
    invitedName: invited[0]?.n ?? null,
    standings: standings.map((s) => ({
      userId: s.userId,
      displayName: s.displayName,
      rank: s.rank,
      score: s.score,
      balance: s.balance,
      openStakes: s.openStakes,
      betCount: s.betCount,
      isSelf: s.userId === viewerId,
      ratingBefore: s.ratingBefore,
      ratingAfter: s.ratingAfter,
    })),
    bets,
    result: c.kind === "duel" && c.status === "final" ? { winnerName: winner } : null,
    viewer: {
      signedIn: viewer !== null,
      entered,
      canJoin: joinable,
      canAccept: pending && viewerId !== null && !entered && c.createdBy !== viewerId && (c.invitedUserId === null || c.invitedUserId === viewerId),
      canDecline: pending && viewerId !== null && (c.invitedUserId === viewerId || c.createdBy === viewerId),
      canBet: entered && live && now < c.endsAt,
    },
  };
}

/** Wallets the bet slip can bet from besides the season wallet (contests entered that are open/live). */
export async function getSlipWallets(): Promise<SlipWalletOption[]> {
  const viewer = await getViewer();
  if (!viewer) return [];
  const db = await getReadyDb();
  return (await listBettableContests(db, viewer.id, new Date())).map(({ contest: c, balance }) => ({
    id: c.id,
    label: c.name,
    balance,
    leagues: c.leagues,
    startsAtMs: c.startsAt.getTime(),
    endsAtMs: c.endsAt.getTime(),
  }));
}
