// Data-access layer used by pages. Server-only: reads the database and the Better Auth session.
import "server-only";
import { eq, inArray } from "drizzle-orm";
import { cache } from "react";
import { getFlair } from "@/lib/progress-data";
import { getShowcaseViews } from "@/lib/achievements-data";
import { headers } from "next/headers";
import {
  ACHIEVEMENTS,
  type AchievementDef,
  achievementHint,
  achievementXp,
  FEED_PAGE_SIZE,
  FEED_PREVIEW_SIZE,
  LEADERBOARD_MIN_SETTLED_BETS,
  LEAGUE_MIN_SETTLED_BETS,
  SHARED_PICKS_LIMIT,
  WEEKLY_MIN_SETTLED_BETS,
  YEAR_MIN_SETTLED_BETS,
  bookYearFor,
  dayIdFor,
  decodeFeedCursor,
  encodeFeedCursor,
  isPickVisible,
  isSportPrizeEligible,
  mainSportAt,
  rankPeriodScores,
  rankSkill,
  rankXp,
  rankStandings,
  rankYearProfit,
  nextPrizeLine,
  seasonDaysLeft,
  type NextPrizeLine,
  skillMinLegs,
  weekBounds,
  yearBounds,
  seasonBounds,
  seasonIdFor,
  tierForRating,
  type League,
  type PlayerFlair,
  type Market,
  type SportEvent,
} from "@alg/core";
import {
  canViewBet,
  getFeedPage,
  getFollowCounts,
  getReactionSummaries,
  getSeasonRecapData,
  getShareOpenPicks,
  getTailCounts,
  isFollowing,
  listFollowing,
  listSeasonsForUser,
  listSharedOpenBets,
  listUserAchievements,
  type ActivityRow,
  type ReactionSummary,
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
  listTrophies,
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
  getMainHistories,
  type TrophyData,
  getPeriodLeaderboardRows,
  getSkillRows,
  getXpBoardRows,
  getYearProfitRows,
  getUserByDisplayName,
  getWalletForDay,
  isGroupMember,
  schema,
  listBetsForUser,
  listBetGroupsForUser,
  listFuturesMarkets,
  listCommonGroups,
  listGroupsForUser,
  listSettledBetsForUser,
  listUpcomingEvents,
  type BetWithLegs,
  type Db,
  type EventWithMarkets,
  type BoardPlayers,
  type LeaderboardRow as DbLeaderboardRow,
  countUnreadNotifications,
} from "@alg/db";
import { getAuth } from "@/server/auth";
import { getReadyDb } from "@/server/db";
import { getDbAfterTick } from "@/server/runtime";
import { POLICIES, limitByIp } from "@/server/rate-limit";
import { marketLabelFor, pickLabelFor } from "./labels";
import type { LbParams, LbPeriod } from "./leaderboard-params";
import { feedCursorSchema, idSchema, inviteCodeSchema, seasonIdSchema } from "./schemas";
import { canTailBet } from "@/server/social-services";
import { DISPLAY_NAME_RE } from "./validation";
import type {
  BetGroupView,
  FuturesMarketView,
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
  LeaderboardHubView,
  LeaderboardView,
  SkillRowView,
  XpRowView,
  AchievementView,
  FeedItemView,
  FeedView,
  ProfileView,
  TrophyView,
  RecapView,
  SharedBetView,
  SharedPickView,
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

interface BetViewOpts {
  viewerId?: string | null;
  /** Attach reaction counts (bet pages) */
  reactions?: boolean;
  /** Compute whether the viewer may tail / fade each bet */
  tailability?: boolean;
}

/** Turns stored bets into display models (labels from the stored events). */
async function toBetViews(db: Db, bets: BetWithLegs[], opts: BetViewOpts = {}): Promise<BetView[]> {
  const eventRows = await getEventsByIds(db, [...new Set(bets.flatMap((b) => b.legs.map((l) => l.eventId)))]);
  const eventById = new Map(eventRows.map((e) => [e.id, e]));
  const tailCounts = await getTailCounts(db, bets.map((b) => b.id));
  const originIds = [...new Set(bets.map((b) => b.tailedFromBetId).filter((x): x is string => !!x))];
  const origins = new Map<string, string>();
  if (originIds.length > 0) {
    const rows = await db
      .select({ id: schema.bets.id, name: schema.user.displayName })
      .from(schema.bets)
      .innerJoin(schema.user, eq(schema.user.id, schema.bets.userId))
      .where(inArray(schema.bets.id, originIds));
    for (const r of rows) origins.set(r.id, r.name);
  }
  const reactions = opts.reactions
    ? await getReactionSummaries(db, "bet", bets.map((b) => b.id), opts.viewerId ?? null)
    : null;
  const now = new Date();
  // Futures bets have no legs: their pick lives in bet_futures. Show it as a single leg.
  const futureIds = bets.filter((b) => b.kind === "future").map((b) => b.id);
  const futurePicks = new Map<string, { team: string; americanOdds: number; title: string; result: BetView["legs"][number]["result"] }>();
  if (futureIds.length > 0) {
    const rows = await db
      .select({ betId: schema.betFutures.betId, team: schema.betFutures.team, americanOdds: schema.betFutures.americanOdds, result: schema.betFutures.result, title: schema.futuresMarkets.title, league: schema.futuresMarkets.league })
      .from(schema.betFutures)
      .innerJoin(schema.futuresMarkets, eq(schema.futuresMarkets.id, schema.betFutures.marketId))
      .where(inArray(schema.betFutures.betId, futureIds));
    for (const r of rows) futurePicks.set(r.betId, { team: r.team, americanOdds: r.americanOdds, title: `${r.league} ${r.title}`, result: r.result ?? "open" });
  }
  return Promise.all(
    bets.map(async (b): Promise<BetView> => ({
      id: b.id,
      placedAt: b.placedAt,
      stake: b.stake,
      potentialPayout: b.potentialPayout,
      status: b.status,
      kind: b.kind as BetView["kind"],
      isLive: b.isLive,
      groupId: b.groupId,
      payout: b.payout,
      tailCounts: tailCounts.get(b.id) ?? { tailed: 0, faded: 0 },
      tailedFrom:
        b.tailedFromBetId && b.tailMode ? { betId: b.tailedFromBetId, mode: b.tailMode, bettorName: origins.get(b.tailedFromBetId) ?? "a player" } : null,
      canTail: opts.tailability ? await canTailBet(db, opts.viewerId ?? null, b, now) : false,
      reactions: reactions?.get(b.id),
      legs:
        b.kind === "future"
          ? futurePicks.has(b.id)
            ? [{ eventLabel: futurePicks.get(b.id)!.title, pickLabel: futurePicks.get(b.id)!.team, marketLabel: "Futures", americanOdds: futurePicks.get(b.id)!.americanOdds, result: futurePicks.get(b.id)!.result }]
            : []
          : b.legs.map((l) => {
              const ev = eventById.get(l.eventId);
              return {
                eventLabel: ev ? `${ev.awayTeam} @ ${ev.homeTeam}` : l.eventId,
                pickLabel: pickLabelFor(l, ev ?? {}),
                marketLabel: marketLabelFor(l),
                americanOdds: l.americanOdds,
                result: l.result ?? "open",
              };
            }),
    })),
  );
}

export async function getMyBets(): Promise<BetView[]> {
  const viewer = await getViewer();
  if (!viewer) return [];
  const db = await getDbAfterTick();
  return toBetViews(db, await listBetsForUser(db, viewer.id, seasonIdFor(new Date())));
}

/** Round robin parents with their child parlays (children are ordinary bets, listed under the parent only). */
export async function getMyBetGroups(): Promise<BetGroupView[]> {
  const viewer = await getViewer();
  if (!viewer) return [];
  const db = await getDbAfterTick();
  const groups = await listBetGroupsForUser(db, viewer.id);
  const out: BetGroupView[] = [];
  for (const g of groups) {
    out.push({
      id: g.group.id,
      placedAt: g.group.createdAt,
      selectionCount: g.group.selectionCount,
      legsPerParlay: g.group.legsPerParlay,
      stakePerBet: g.group.stakePerBet,
      totalStake: g.totalStake,
      totalPayout: g.totalPayout,
      openCount: g.openCount,
      status: g.status,
      children: await toBetViews(db, g.bets),
    });
  }
  return out;
}

/** Open futures markets for the Futures page. */
export async function getFuturesBoard(): Promise<FuturesMarketView[]> {
  const db = await getDbAfterTick();
  const markets = await listFuturesMarkets(db, { statuses: ["open"] });
  return markets.map((m) => ({
    id: m.id,
    league: m.league,
    title: m.title,
    closesAt: m.closesAt,
    endsAt: m.endsAt,
    selections: m.selections.map((s) => ({ id: s.id, team: s.team, americanOdds: s.americanOdds })),
  }));
}

type ProfitView = Extract<LeaderboardView, { metric: "profit" }>;

function profitView(
  standings: { userId: string; displayName: string; profit: number; settledBets: number; rank: number | null; eligible: boolean }[],
  periodLabel: string,
  minRequired: number,
): ProfitView {
  const view = (r: (typeof standings)[number]) => ({
    userId: r.userId,
    displayName: r.displayName,
    profit: r.profit,
    settledBets: r.settledBets,
    rank: r.rank,
  });
  return {
    metric: "profit",
    periodLabel,
    minRequired,
    ranked: standings.filter((r) => r.eligible).map(view),
    unranked: standings.filter((r) => !r.eligible).map(view),
  };
}

/** The group page's compact panel: this month's profit board among the members. */
function buildMonthProfitView(dbRows: DbLeaderboardRow[], now: Date): ProfitView {
  return profitView(rankStandings(dbRows), seasonLabel(now), LEADERBOARD_MIN_SETTLED_BETS);
}

const weekFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" });

function periodWindow(period: LbPeriod, now: Date): { start: Date; end: Date; label: string } {
  if (period === "all") return { start: new Date(0), end: new Date(now.getTime() + 1), label: "All time" };
  if (period === "week") {
    const w = weekBounds(now);
    return { start: w.start, end: w.end, label: `Week of ${weekFmt.format(w.start)} \u2013 ${weekFmt.format(new Date(w.end.getTime() - 1))} (Mon\u2013Sun, ET)` };
  }
  if (period === "year") {
    const year = bookYearFor(now);
    return { ...yearBounds(year), label: String(year) };
  }
  return { ...seasonBounds(seasonIdFor(now)), label: seasonLabel(now) };
}

/**
 * One board of the Leaderboards hub (ADR 0007): metric x period x scope. Bad scopes degrade to
 * "all" (following when signed out, a group the viewer is not in). Returns the resolved params.
 */
export async function getLeaderboardHub(requested: LbParams): Promise<LeaderboardHubView> {
  const viewer = await getViewer();
  const db = await getDbAfterTick();
  const now = new Date();
  const groups = viewer ? (await listGroupsForUser(db, viewer.id)).map((g) => ({ id: g.id, name: g.name })) : [];

  let scope = requested.scope;
  if (scope.kind === "following" && !viewer) scope = { kind: "all" };
  if (scope.kind === "group" && !groups.some((g) => g.id === (scope as { groupId: string }).groupId)) scope = { kind: "all" };
  const params: LbParams = { ...requested, scope };

  const players: BoardPlayers =
    scope.kind === "following" && viewer
      ? { kind: "following", viewerId: viewer.id }
      : scope.kind === "group"
        ? { kind: "group", groupId: scope.groupId }
        : { kind: "all" };
  const league: League | undefined = scope.kind === "league" ? scope.league : undefined;
  const isAll = params.period === "all";
  const period: Exclude<LbPeriod, "all"> = params.period === "all" ? "year" : params.period;
  const win = periodWindow(params.period, now);
  const seasonId = seasonIdFor(now);

  if (params.metric === "xp") {
    // XP earned in the window (all time = the whole ledger). League scopes were mapped to "all" by the params parser.
    const rows = await getXpBoardRows(db, { from: isAll ? undefined : win.start, to: isAll ? undefined : win.end, players });
    const ranked = rankXp(rows).map((r): XpRowView => ({ userId: r.userId, displayName: r.displayName, xp: r.xp, rank: r.rank }));
    await attachFlair(ranked);
    return { params, viewerId: viewer?.id ?? null, groups, sport: null, board: { metric: "xp", periodLabel: win.label, minRequired: 0, ranked, unranked: [] } };
  }

  if (params.metric === "skill") {
    const rows = await getSkillRows(db, { from: win.start, to: win.end, league, players });
    const minRequired = skillMinLegs(period);
    const standings = rankSkill(rows, minRequired);
    const view = (r: (typeof standings)[number]): SkillRowView => ({
      userId: r.userId, displayName: r.displayName, z: r.z, hitRate: r.hitRate, marketRate: r.marketRate, n: r.n, rank: r.rank,
    });
    const ranked = standings.filter((r) => r.eligible).map(view);
    const unranked = standings.filter((r) => !r.eligible).map(view);
    await attachFlair([...ranked, ...unranked]);
    return { params, viewerId: viewer?.id ?? null, groups, sport: null, board: { metric: "skill", periodLabel: win.label, minRequired, ranked, unranked } };
  }

  let board: ProfitView;
  if (period === "month" && !league) {
    const rows = await getLeaderboardRows(db, seasonId, { players });
    board = profitView(rankStandings(rows), win.label, LEADERBOARD_MIN_SETTLED_BETS);
  } else if (period === "year") {
    const rows = await getYearProfitRows(db, bookYearFor(now), { settledFrom: win.start, settledTo: win.end, league, players });
    board = profitView(rankYearProfit(rows), win.label, YEAR_MIN_SETTLED_BETS);
  } else {
    // week, or month within one league: realized profit on settled bets
    const rows = await getPeriodLeaderboardRows(db, seasonId, {
      settledFrom: period === "week" ? win.start : undefined,
      settledTo: period === "week" ? win.end : undefined,
      league,
      players,
    });
    const min = period === "week" ? WEEKLY_MIN_SETTLED_BETS : LEAGUE_MIN_SETTLED_BETS;
    board = profitView(rankPeriodScores(rows, min), win.label, min);
  }
  await attachFlair([...board.ranked, ...board.unranked]);
  // Sport board (progression.md section 10): Profit / Month / one league. Mark players for whom that league is their prize-eligible main.
  let sport: LeaderboardHubView["sport"] = null;
  if (league && period === "month") {
    sport = { league, viewerMain: null };
    try {
      const rows = [...board.ranked, ...board.unranked];
      const histories = await getMainHistories(db, [...new Set([...rows.map((r) => r.userId), ...(viewer ? [viewer.id] : [])])]);
      for (const r of rows) if (isSportPrizeEligible(histories.get(r.userId) ?? [], seasonId, league)) r.sportPrize = league;
      if (viewer) sport.viewerMain = mainSportAt(histories.get(viewer.id) ?? [], now);
    } catch (e) {
      console.error("[sport board] failed", e);
    }
  }
  return { params, viewerId: viewer?.id ?? null, groups, board, sport };
}

/** Fills in `flair` (avatar, frame, level, fandom) on board rows. Never fails the board. */
async function attachFlair(rows: { userId: string; flair?: PlayerFlair }[]): Promise<void> {
  try {
    const flair = await getFlair(rows.map((r) => r.userId));
    for (const r of rows) r.flair = flair.get(r.userId);
  } catch (e) {
    console.error("[flair] failed", e);
  }
}

// ---------------------------------------------------------------------------
// Groups
// ---------------------------------------------------------------------------

export async function getMyFollowing(): Promise<{ userId: string; displayName: string }[]> {
  const viewer = await getViewer();
  if (!viewer) return [];
  const db = await getReadyDb();
  return listFollowing(db, viewer.id);
}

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
    viewerId: viewer.id,
    name: group.name,
    inviteCode: group.inviteCode,
    isOwner: group.ownerId === viewer.id,
    ownerName: group.members.find((m) => m.userId === group.ownerId)?.displayName ?? "",
    members: group.members.map((m) => ({ userId: m.userId, displayName: m.displayName, isOwner: m.userId === group.ownerId })),
    leaderboard: buildMonthProfitView(await getGroupLeaderboardRows(db, group.id, seasonIdFor(now)), now),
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

const achievementViews = (earned: { achievementId: string; earnedAt: Date }[], includeLocked: boolean): AchievementView[] => {
  const byId = new Map(earned.map((e) => [e.achievementId, e.earnedAt]));
  return ACHIEVEMENTS.filter((a) => includeLocked || byId.has(a.id)).map((a) => ({
    id: a.id,
    name: a.name,
    description: a.description,
    tier: a.tier,
    category: a.category,
    hint: achievementHint(a),
    pending: (a as AchievementDef).pending ?? null,
    xp: achievementXp(a.tier),
    earned: byId.has(a.id),
    earnedAt: byId.get(a.id) ?? null,
  }));
};

const toReactionView = (s: ReactionSummary | undefined) => s ?? { counts: { fire: 0, clap: 0, laugh: 0, ice: 0 }, mine: null };

async function toSharedPicks(db: Db, viewerId: string, rows: Awaited<ReturnType<typeof listSharedOpenBets>>): Promise<SharedPickView[]> {
  const views = await toBetViews(db, rows, { viewerId, tailability: true });
  return views.map((bet, i) => ({ bet, bettorName: rows[i]!.displayName }));
}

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
  const [record, settled, common, friends, rating, finishes, counts, following, earned, seasons, sharing, sharedRows, trophyData] = await Promise.all([
    getBetRecord(db, u.id),
    listSettledBetsForUser(db, u.id, 20),
    viewer && !isSelf ? listCommonGroups(db, viewer.id, u.id) : Promise.resolve([]),
    isSelf ? countReferrals(db, u.id) : Promise.resolve(null),
    getDuelRating(db, u.id),
    listTournamentFinishes(db, u.id, 8),
    getFollowCounts(db, u.id),
    viewer && !isSelf ? isFollowing(db, viewer.id, u.id) : Promise.resolve(false),
    listUserAchievements(db, u.id),
    listSeasonsForUser(db, u.id),
    isSelf ? getShareOpenPicks(db, u.id) : Promise.resolve(null),
    viewer && !isSelf ? listSharedOpenBets(db, viewer.id, { authorId: u.id, limit: SHARED_PICKS_LIMIT }) : Promise.resolve([]),
    listTrophies(db, u.id),
  ]);
  return {
    displayName: u.displayName,
    userId: u.id,
    isSelf,
    seasonLabel: seasonLabel(now),
    profit: mine ? mine.profit : null,
    rank: mine ? mine.rank : null,
    seasonSettledBets: mine ? mine.settledBets : 0,
    record,
    recent: await toBetViews(db, settled, { viewerId: viewer?.id ?? null }),
    commonGroups: common.map((g) => ({ id: g.id, name: g.name })),
    friendsBroughtIn: friends,
    signedIn: viewer !== null,
    duel: { rating: rating.rating, tier: tierForRating(rating.rating), wins: rating.wins, losses: rating.losses, draws: rating.draws },
    tournamentFinishes: finishes.map((f) => ({ contestId: f.contestId, name: f.name, finalRank: f.finalRank, entrants: f.entrants })),
    followers: counts.followers,
    following: counts.following,
    isFollowing: following,
    achievements: achievementViews(earned, isSelf),
    showcase: await getShowcaseViews(db, u.id, earned),
    shareOpenPicks: sharing,
    sharedPicks: viewer ? await toSharedPicks(db, viewer.id, sharedRows) : [],
    recapSeasons: seasons.map((id) => ({ id, label: monthFmt.format(seasonBounds(id).start) })),
    trophies: trophyViews(trophyData),
  };
}

const trophyWeekFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" });

/** Trophy case rows from existing data: board finishes (XP ledger), tournament, bracket and league wins. Best and newest first. */
function trophyViews(t: TrophyData): TrophyView[] {
  const out: TrophyView[] = [];
  for (const b of t.boards) {
    if (b.period === "season") {
      const tone = b.rank === 1 ? "champion" : b.rank <= 10 ? "top10" : "top100";
      const title = b.rank === 1 ? "Season champion" : b.rank <= 10 ? "Season top 10" : "Season top 100";
      out.push({ key: `season:${b.id}`, kind: "season", title, detail: monthFmt.format(seasonBounds(b.id).start), rank: b.rank, href: null, tone });
    } else {
      const start = weekBounds(new Date(`${b.id}T17:00:00Z`)).start;
      out.push({ key: `week:${b.id}`, kind: "week", title: b.rank === 1 ? "Weekly winner" : "Weekly top 10", detail: `Week of ${trophyWeekFmt.format(start)}`, rank: b.rank, href: null, tone: b.rank === 1 ? "champion" : "top10" });
    }
  }
  const order = (x: TrophyView) => (x.kind === "season" ? 0 : 1);
  out.sort((a, b) => order(a) - order(b)); // stable: newest first within each kind
  for (const c of t.tournaments) out.push({ key: `t:${c.contestId}`, kind: "tournament", title: "Tournament champion", detail: c.name, rank: null, href: `/contests/${c.contestId}`, tone: "win" });
  for (const c of t.brackets) out.push({ key: `b:${c.id}`, kind: "bracket", title: "Bracket champion", detail: c.name, rank: null, href: `/brackets/${c.id}`, tone: "win" });
  for (const c of t.leagues) out.push({ key: `l:${c.id}`, kind: "league", title: "League champion", detail: c.name, rank: null, href: `/leagues/${c.id}`, tone: "win" });
  return out;
}

/** A bet for the public share page: visible once settled, or to its owner (and, if they opted in, group co-members) while open. */
export async function getSharedBet(betId: string): Promise<SharedBetView | null> {
  if (!idSchema.safeParse(betId).success) return null;
  const viewer = await getViewer();
  const db = await getDbAfterTick();
  const bet = await getBetWithLegs(db, betId);
  if (!bet) return null;
  const isOwner = viewer?.id === bet.userId;
  if (!(await canViewBet(db, viewer?.id ?? null, bet))) return null;
  const owner = await db
    .select({ displayName: schema.user.displayName })
    .from(schema.user)
    .where(eq(schema.user.id, bet.userId))
    .limit(1);
  const [view] = await toBetViews(db, [bet], { viewerId: viewer?.id ?? null, reactions: true, tailability: true });
  return { bet: view!, bettorName: owner[0]?.displayName ?? "A player", bettorId: bet.userId, isOwner, signedIn: viewer !== null };
}

// ---------------------------------------------------------------------------
// Activity feed
// ---------------------------------------------------------------------------

const coinsText = (n: number) => `${n.toLocaleString("en-US")} coins`;
const feedWhenFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
const legsText = (n: number) => (n > 1 ? `${n}-leg parlay` : "single");
/** What a feed headline calls the bet: its kind first (ADR 0008), else single / N-leg parlay. */
function betNoun(p: { betKind?: unknown; roundRobin?: unknown; legCount?: unknown }): string {
  const n = typeof p.legCount === "number" ? p.legCount : 0;
  if (p.betKind === "sgp") return "same-game parlay";
  if (p.betKind === "teaser") return n > 1 ? `${n}-leg teaser` : "teaser";
  if (p.betKind === "future") return "futures bet";
  if (p.roundRobin === true) return "round robin parlay";
  return legsText(n);
}

function describeActivity(a: ActivityRow): { headline: string; href: string | null; achievementId: string | null } {
  const p = a.payload as Record<string, unknown>;
  const num = (k: string) => (typeof p[k] === "number" ? (p[k] as number) : 0);
  const str = (k: string) => (typeof p[k] === "string" ? (p[k] as string) : "");
  switch (a.kind) {
    case "bet_win":
      return { headline: `won ${coinsText(num("payout") - num("stake"))} on a ${betNoun(p)}`, href: `/bet/${str("betId")}`, achievementId: null };
    case "bet_loss":
      return { headline: `lost ${coinsText(num("stake"))} on a ${betNoun(p)}`, href: `/bet/${str("betId")}`, achievementId: null };
    case "duel_result": {
      const r = str("result");
      const opp = str("opponentName");
      const headline = r === "won" ? `beat ${opp} in a duel` : r === "lost" ? `lost a duel to ${opp}` : `drew a duel with ${opp}`;
      return { headline, href: `/contests/${str("contestId")}`, achievementId: null };
    }
    case "tournament_finish":
      return { headline: `finished #${num("rank")} of ${num("entrants")} in ${str("name")}`, href: `/contests/${str("contestId")}`, achievementId: null };
    case "achievement": {
      const id = str("achievementId");
      return { headline: `earned the ${str("name") || id} badge`, href: `/u/${encodeURIComponent(a.actorName)}`, achievementId: id };
    }
    case "group_join":
      return { headline: `joined ${str("groupName") || "a group"}`, href: `/groups/${str("groupId")}`, achievementId: null };
    case "bracket_champion":
      return { headline: `won the ${str("name")} bracket (${num("entrants")} players)`, href: `/brackets/${str("bracketId")}`, achievementId: null };
    case "league_champion":
      return { headline: `won the ${str("name")} league`, href: `/leagues/${str("leagueId")}`, achievementId: null };
  }
}

async function toFeedItems(db: Db, rows: ActivityRow[], viewerId: string): Promise<FeedItemView[]> {
  const reactions = await getReactionSummaries(db, "activity", rows.map((r) => r.id), viewerId);
  const flair = await getFlair(rows.map((r) => r.actorId)).catch(() => new Map<string, PlayerFlair>());
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    actorName: r.actorName,
    actorFlair: flair.get(r.actorId),
    ...describeActivity(r),
    whenLabel: feedWhenFmt.format(r.occurredAt),
    reactions: toReactionView(reactions.get(r.id)),
  }));
}

/** The signed-in viewer's feed page (null when signed out). `rawCursor` comes from ?cursor=. */
export async function getFeed(rawCursor?: string): Promise<FeedView | null> {
  const viewer = await getViewer();
  if (!viewer) return null;
  const db = await getDbAfterTick();
  const parsedCursor = feedCursorSchema.safeParse(rawCursor);
  const cursor = parsedCursor.success && parsedCursor.data ? decodeFeedCursor(parsedCursor.data) : null;
  const page = await getFeedPage(db, viewer.id, { cursor, limit: FEED_PAGE_SIZE });
  const shared = cursor ? [] : await listSharedOpenBets(db, viewer.id, { limit: SHARED_PICKS_LIMIT });
  return {
    signedIn: true,
    items: await toFeedItems(db, page.items, viewer.id),
    nextCursor: page.next ? encodeFeedCursor(page.next) : null,
    sharedPicks: await toSharedPicks(db, viewer.id, shared),
    sharingEnabled: await getShareOpenPicks(db, viewer.id),
  };
}

/** The latest few feed items for the board's compact panel (null when signed out). Losses stay on the full /feed only. */
export async function getFeedPreview(limit = FEED_PREVIEW_SIZE): Promise<FeedItemView[] | null> {
  const viewer = await getViewer();
  if (!viewer) return null;
  const db = await getReadyDb();
  const page = await getFeedPage(db, viewer.id, { limit: limit * 4 });
  const kept = page.items.filter((r) => r.kind !== "bet_loss").slice(0, limit);
  return toFeedItems(db, kept, viewer.id);
}

/** Open picks shared by members of one group (viewer must be a member). */
export async function getGroupSharedPicks(groupId: string): Promise<SharedPickView[]> {
  const viewer = await getViewer();
  if (!viewer || !idSchema.safeParse(groupId).success) return [];
  const db = await getReadyDb();
  if (!(await isGroupMember(db, groupId, viewer.id))) return [];
  return toSharedPicks(db, viewer.id, await listSharedOpenBets(db, viewer.id, { groupId, limit: SHARED_PICKS_LIMIT }));
}

// ---------------------------------------------------------------------------
// Season recap
// ---------------------------------------------------------------------------

/** Public recap for one player and season. Null for unknown players, malformed or future seasons, or no play that season. */
export async function getRecap(displayName: string, seasonId: string): Promise<RecapView | null> {
  if (!DISPLAY_NAME_RE.test(displayName) || !seasonIdSchema.safeParse(seasonId).success) return null;
  const now = new Date();
  if (seasonId > seasonIdFor(now)) return null;
  const db = await getDbAfterTick();
  const u = await getUserByDisplayName(db, displayName);
  if (!u) return null;
  const bounds = seasonBounds(seasonId);
  const standings = rankStandings(await getLeaderboardRows(db, seasonId));
  const mine = standings.find((r) => r.userId === u.id);
  if (!mine) return null;
  const [data, earned] = await Promise.all([
    getSeasonRecapData(db, u.id, seasonId, bounds),
    listUserAchievements(db, u.id, bounds),
  ]);
  let biggestHit: RecapView["biggestHit"] = null;
  if (data.biggestHit) {
    const bet = await getBetWithLegs(db, data.biggestHit.betId);
    if (bet) {
      const [view] = await toBetViews(db, [bet]);
      const legs = view!.legs;
      biggestHit = {
        betId: bet.id,
        profit: data.biggestHit.profit,
        pickLabel: legs.length > 1 ? `${legs.length}-leg parlay` : (legs[0]?.pickLabel ?? "Single"),
      };
    }
  }
  const best = data.sports[0];
  return {
    displayName: u.displayName,
    seasonId,
    seasonLabel: monthFmt.format(bounds.start),
    profit: mine.profit,
    rank: mine.rank,
    rankedOf: standings.filter((r) => r.rank !== null).length,
    record: data.record,
    biggestHit,
    bestSport: best && best.profit > 0 ? { league: best.league, profit: best.profit } : null,
    duels: data.duels,
    achievements: achievementViews(earned, false),
    isCurrentSeason: seasonId === seasonIdFor(now),
  };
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

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------

/** Unread notification count for the signed-in user (0 when signed out). Cached per request. */
export const getUnreadNotificationCount = cache(async (): Promise<number> => {
  const viewer = await getViewer();
  if (!viewer) return 0;
  return countUnreadNotifications(await getReadyDb(), viewer.id);
});

// ---------------------------------------------------------------------------
// Season standing (Board "Your standing" card)
// ---------------------------------------------------------------------------

export interface SeasonStandingView {
  /** Season rank among ranked players; null while unranked. */
  rank: number | null;
  /** Ranked players this season. */
  fieldSize: number;
  profit: number;
  settledBets: number;
  minRequired: number;
  next: NextPrizeLine | null;
  daysLeft: number;
}

/** The viewer's place on the season profit board (the same board as Leaderboards month / all); null when signed out. */
export async function getSeasonStanding(): Promise<SeasonStandingView | null> {
  const viewer = await getViewer();
  if (!viewer) return null;
  const db = await getDbAfterTick();
  const now = new Date();
  const standings = rankStandings(await getLeaderboardRows(db, seasonIdFor(now), { players: { kind: "all" } }));
  const ranked = standings.filter((r) => r.eligible);
  const me = standings.find((r) => r.userId === viewer.id);
  const rank = me?.rank ?? null;
  const profit = me?.profit ?? 0;
  return {
    rank,
    fieldSize: ranked.length,
    profit,
    settledBets: me?.settledBets ?? 0,
    minRequired: LEADERBOARD_MIN_SETTLED_BETS,
    next: nextPrizeLine(rank, profit, ranked.map((r) => r.profit)),
    daysLeft: seasonDaysLeft(now),
  };
}
