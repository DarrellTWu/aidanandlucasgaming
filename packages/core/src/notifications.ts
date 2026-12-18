// In-app notifications: the kind registry (pure). Each kind maps a stored payload to display copy and
// belongs to one user-mutable category. Copy is calm and factual: no urgency, no pressure to return.

export type NotificationCategory = "bets" | "competitions" | "social" | "achievements";

export const NOTIFICATION_CATEGORIES: { id: NotificationCategory; label: string; hint: string }[] = [
  { id: "bets", label: "Bets", hint: "When your bets settle" },
  { id: "competitions", label: "Competitions", hint: "Duels, tournaments, pools and brackets" },
  { id: "social", label: "Social", hint: "Follows, group joins and tails" },
  { id: "achievements", label: "Achievements", hint: "Badges and season recaps" },
];

export type NotificationKind =
  | "bet_settled"
  | "duel_challenge"
  | "duel_accepted"
  | "contest_finished"
  | "pool_round"
  | "pool_eliminated"
  | "pool_finished"
  | "bracket_result"
  | "group_join"
  | "followed"
  | "tailed"
  | "referral_rookie"
  | "achievement"
  | "level_up"
  | "mission_complete"
  | "streak_milestone"
  | "streak_at_risk"
  | "recap_ready";

export type NotificationPayload = Record<string, unknown>;

export interface NotificationCopy {
  title: string;
  body: string;
}

interface KindDef {
  category: NotificationCategory;
  format: (p: NotificationPayload) => NotificationCopy;
}

const str = (v: unknown, fallback: string): string => (typeof v === "string" && v.length > 0 ? v : fallback);
const num = (v: unknown, fallback = 0): number => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
const coins = (n: number) => `${Math.round(n).toLocaleString("en-US")} coin${Math.round(n) === 1 ? "" : "s"}`;
const ordinal = (n: number) => {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
};

const KINDS: Record<NotificationKind, KindDef> = {
  bet_settled: {
    category: "bets",
    format: (p) => {
      const status = str(p.status, "won");
      const count = Math.max(1, num(p.count, 1));
      const stake = num(p.stake);
      const payout = num(p.payout);
      const rr = p.roundRobin === true;
      const what = rr ? `Your round robin (${count} parlays)` : "Your bet";
      switch (status) {
        case "won":
          return { title: `${what} won`, body: `+${coins(payout - stake)} profit (paid ${coins(payout)} on ${coins(stake)}).` };
        case "lost":
          return { title: `${what} lost`, body: `${coins(stake)} staked. On to the next one.` };
        case "push":
          return { title: `${what} pushed`, body: `Stake of ${coins(stake)} returned.` };
        case "void":
          return { title: `${what} was voided`, body: `Stake of ${coins(stake)} returned.` };
        default:
          // a round robin can settle to a mix of results
          return { title: `${what} settled`, body: `Returned ${coins(payout)} on ${coins(stake)} staked.` };
      }
    },
  },
  duel_challenge: {
    category: "competitions",
    format: (p) => ({
      title: `${str(p.fromName, "Someone")} challenged you to a duel`,
      body: `${str(p.name, "Duel")}. Accept before it starts, or decline.`,
    }),
  },
  duel_accepted: {
    category: "competitions",
    format: (p) => ({
      title: `${str(p.opponentName, "Your opponent")} accepted your duel`,
      body: `${str(p.name, "Duel")} is on.`,
    }),
  },
  contest_finished: {
    category: "competitions",
    format: (p) => {
      const rank = num(p.rank);
      const n = num(p.entrants);
      if (p.duelResult === "won") return { title: `You won ${str(p.name, "the duel")}`, body: `Beat ${str(p.opponentName, "your opponent")}.` };
      if (p.duelResult === "lost") return { title: `${str(p.name, "Duel")} finished`, body: `${str(p.opponentName, "Your opponent")} took this one.` };
      if (p.duelResult === "draw") return { title: `${str(p.name, "Duel")} ended in a draw`, body: `You and ${str(p.opponentName, "your opponent")} finished level.` };
      return {
        title: `${str(p.name, "Contest")} finished`,
        body: rank > 0 ? `You placed ${ordinal(rank)}${n > 0 ? ` of ${n}` : ""}.` : "Final standings are in.",
      };
    },
  },
  pool_round: {
    category: "competitions",
    format: (p) => ({
      title: `${str(p.name, "Pool")}: round graded`,
      body: p.survived === true ? `You survived ${str(p.roundLabel, "the round")}.` : `${str(p.roundLabel, "The round")} has been graded.`,
    }),
  },
  pool_eliminated: {
    category: "competitions",
    format: (p) => ({
      title: `You were eliminated from ${str(p.name, "a pool")}`,
      body: `Out in ${str(p.roundLabel, "a round")}. The next pool is a fresh start.`,
    }),
  },
  pool_finished: {
    category: "competitions",
    format: (p) => {
      const rank = num(p.rank);
      return {
        title: `${str(p.name, "Pool")} finished`,
        body: p.won === true ? "You won it." : rank > 0 ? `You placed ${ordinal(rank)}.` : "Final standings are in.",
      };
    },
  },
  bracket_result: {
    category: "competitions",
    format: (p) => {
      const name = str(p.bracketName, "Bracket");
      const round = str(p.roundLabel, "the round");
      if (p.champion === true) return { title: `You won ${name}`, body: `Champion after ${round}.` };
      return p.advanced === true
        ? { title: `${name}: you advance`, body: `You won ${round} against ${str(p.opponentName, "your opponent")}.` }
        : { title: `${name}: knocked out`, body: `${str(p.opponentName, "Your opponent")} won ${round}.` };
    },
  },
  group_join: {
    category: "social",
    format: (p) => ({
      title: `${str(p.name, "Someone")} joined ${str(p.groupName, "your group")}`,
      body: "They used your invite link.",
    }),
  },
  followed: {
    category: "social",
    format: (p) => ({ title: `${str(p.name, "Someone")} followed you`, body: "They will see your public activity." }),
  },
  tailed: {
    category: "social",
    format: (p) => ({
      title: p.mode === "fade" ? `${str(p.name, "Someone")} faded your pick` : `${str(p.name, "Someone")} tailed your pick`,
      body: p.mode === "fade" ? "They bet the other side of your shared bet." : "They placed the same bet as your shared bet.",
    }),
  },
  referral_rookie: {
    category: "social",
    format: (p) => ({ title: `${str(p.name, "A player you referred")} finished their rookie quests: +${Math.max(0, num(p.xp, 100))} XP`, body: "Thanks for bringing them in. Referral XP never touches coins." }),
  },
  achievement: {
    category: "achievements",
    format: (p) => ({ title: `Badge earned: ${str(p.name, "New badge")}`, body: "Added to your profile." }),
  },
  level_up: {
    category: "achievements",
    format: (p) => ({ title: `Level ${Math.max(1, num(p.level, 1))} reached`, body: str(p.unlocks, "Keep going. New cosmetics unlock as you level.") }),
  },
  mission_complete: {
    category: "achievements",
    format: (p) => ({ title: `Mission complete: ${str(p.title, "Daily mission")}`, body: `+${Math.max(0, num(p.xp, 100))} XP. A new mission is dealt tomorrow.` }),
  },
  streak_milestone: {
    category: "achievements",
    format: (p) => ({
      title: `${Math.max(1, num(p.days, 7))}-day streak`,
      body: p.freezeEarned === true ? "You earned a streak freeze. It covers a missed day automatically." : "Your streak keeps growing. Streaks only pay XP.",
    }),
  },
  streak_at_risk: {
    category: "achievements",
    format: (p) => ({
      title: `Your ${Math.max(1, num(p.days, 3))}-day streak is still alive`,
      body: "A quick visit today keeps it going. Streaks only pay XP; there is nothing to lose but XP.",
    }),
  },
  recap_ready: {
    category: "achievements",
    format: (p) => ({ title: `Your ${str(p.label, "season")} recap is ready`, body: "See how the month went." }),
  },
};

export const NOTIFICATION_KINDS = Object.keys(KINDS) as NotificationKind[];

export function isNotificationKind(k: string): k is NotificationKind {
  return Object.prototype.hasOwnProperty.call(KINDS, k);
}

export function notificationCategory(kind: NotificationKind): NotificationCategory {
  return KINDS[kind].category;
}

/** Display copy for a stored notification. Unknown kinds (e.g. from a newer deploy) get a neutral fallback. */
export function formatNotification(kind: string, payload: NotificationPayload | null | undefined): NotificationCopy {
  if (!isNotificationKind(kind)) return { title: "New notification", body: "" };
  return KINDS[kind].format(payload ?? {});
}

/** Category preferences: a missing entry means on. */
export type NotificationPrefs = Record<NotificationCategory, boolean>;
export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = { bets: true, competitions: true, social: true, achievements: true };

export function isCategoryEnabled(prefs: Partial<NotificationPrefs> | null | undefined, kind: NotificationKind): boolean {
  return prefs?.[notificationCategory(kind)] !== false;
}

/** "Today" vs "Earlier" grouping, by the New York calendar day (the book's timezone). */
export function groupNotificationsByDay<T extends { createdAt: Date }>(items: T[], now: Date, dayOf: (d: Date) => string): { today: T[]; earlier: T[] } {
  const today = dayOf(now);
  const out = { today: [] as T[], earlier: [] as T[] };
  for (const i of items) (dayOf(i.createdAt) === today ? out.today : out.earlier).push(i);
  return out;
}
