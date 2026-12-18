"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { contestWindowFor, type League } from "@alg/core";
import {
  ContestError,
  NotFoundError,
  PlayLimitError,
  acceptDuel,
  createContest,
  createDuel,
  declineDuel,
  getUserByDisplayName,
  joinContest,
} from "@alg/db";
import { getViewer } from "@/lib/data";
import { challengeSchema, firstIssue, formString, groupTournamentSchema, idSchema } from "@/lib/schemas";
import { POLICIES, limitByUser } from "@/server/rate-limit";
import { getReadyDb } from "@/server/db";
import { notifyDuelAccepted, notifyDuelChallenge } from "@/server/notification-services";

export interface ContestFormState {
  error?: string;
  values?: { opponent?: string; name?: string };
}

const WINDOW_LABEL = { tonight: "Tonight", weekend: "This weekend", week: "Next 7 days" } as const;
const SLOW_DOWN = "You're doing that too quickly. Try again in a little while.";

function contestError(e: unknown): string {
  if (e instanceof ContestError || e instanceof PlayLimitError) return e.message;
  if (e instanceof NotFoundError) return "That contest no longer exists.";
  console.error("[contests]", e);
  return "Something went wrong. Please try again.";
}

const leaguesOf = (league: "all" | League): League[] | null => (league === "all" ? null : [league]);

/** Challenge a named player (invite) or leave the opponent blank for an open challenge. */
export async function createDuelAction(_prev: ContestFormState, fd: FormData): Promise<ContestFormState> {
  const viewer = await getViewer();
  if (!viewer) return { error: "Sign in to challenge someone." };
  const values = { opponent: formString(fd, "opponent")?.trim() ?? "" };
  const parsed = challengeSchema.safeParse({
    opponent: formString(fd, "opponent") ?? "",
    window: formString(fd, "window"),
    league: formString(fd, "league") ?? "all",
  });
  if (!parsed.success) return { error: firstIssue(parsed.error), values };
  if (!(await limitByUser(POLICIES.contestCreate, viewer.id))) return { error: SLOW_DOWN, values };

  const db = await getReadyDb();
  const now = new Date();
  let id: string;
  try {
    let opponentId: string | null = null;
    if (parsed.data.opponent) {
      const opp = await getUserByDisplayName(db, parsed.data.opponent);
      if (!opp) return { error: `No player named "${parsed.data.opponent}".`, values };
      opponentId = opp.id;
    }
    const { startsAt, endsAt } = contestWindowFor(parsed.data.window, now);
    const league = parsed.data.league;
    const duel = await createDuel(db, {
      challengerId: viewer.id,
      opponentId,
      name: `${WINDOW_LABEL[parsed.data.window]}${league === "all" ? "" : ` ${league}`} duel`,
      startsAt,
      endsAt,
      leagues: leaguesOf(league),
      now,
    });
    id = duel.id;
    await notifyDuelChallenge(db, { contestId: duel.id, name: duel.name, challengerId: viewer.id, opponentId, now });
  } catch (e) {
    return { error: contestError(e), values };
  }
  revalidatePath("/", "layout");
  redirect(`/contests/${id}`);
}

export async function acceptDuelAction(contestId: string): Promise<{ error: string } | void> {
  const viewer = await getViewer();
  if (!viewer) redirect("/sign-in?next=%2Fcontests%2Fduels");
  const parsed = idSchema.safeParse(contestId);
  if (!parsed.success) return { error: "That challenge is not valid." };
  if (!(await limitByUser(POLICIES.contestAccept, viewer.id))) return { error: SLOW_DOWN };
  try {
    const db = await getReadyDb();
    const now = new Date();
    await acceptDuel(db, parsed.data, viewer.id, now);
    await notifyDuelAccepted(db, parsed.data, viewer.id, now);
  } catch (e) {
    return { error: contestError(e) };
  }
  revalidatePath("/", "layout");
  redirect(`/contests/${parsed.data}`);
}

export async function declineDuelAction(contestId: string): Promise<{ error: string } | void> {
  const viewer = await getViewer();
  if (!viewer) redirect("/sign-in?next=%2Fcontests%2Fduels");
  const parsed = idSchema.safeParse(contestId);
  if (!parsed.success) return { error: "That challenge is not valid." };
  if (!(await limitByUser(POLICIES.contestAccept, viewer.id))) return { error: SLOW_DOWN };
  try {
    await declineDuel(await getReadyDb(), parsed.data, viewer.id);
  } catch (e) {
    return { error: contestError(e) };
  }
  revalidatePath("/", "layout");
  redirect("/contests/duels");
}

export async function joinContestAction(contestId: string): Promise<{ error: string } | void> {
  const viewer = await getViewer();
  if (!viewer) redirect("/sign-in?next=%2Fcontests");
  const parsed = idSchema.safeParse(contestId);
  if (!parsed.success) return { error: "That contest is not valid." };
  if (!(await limitByUser(POLICIES.contestJoin, viewer.id))) return { error: SLOW_DOWN };
  try {
    await joinContest(await getReadyDb(), parsed.data, viewer.id, new Date());
  } catch (e) {
    return { error: contestError(e) };
  }
  revalidatePath("/", "layout");
  redirect(`/contests/${parsed.data}`);
}

/** Group tournament: public to the group's members only, same contest bankroll (CONTEST_BANKROLL). */
export async function createGroupTournamentAction(_prev: ContestFormState, fd: FormData): Promise<ContestFormState> {
  const viewer = await getViewer();
  if (!viewer) return { error: "Sign in to create a tournament." };
  const values = { name: formString(fd, "name")?.trim() ?? "" };
  const parsed = groupTournamentSchema.safeParse({
    groupId: formString(fd, "groupId"),
    name: formString(fd, "name"),
    window: formString(fd, "window"),
    league: formString(fd, "league") ?? "all",
  });
  if (!parsed.success) return { error: firstIssue(parsed.error), values };
  if (!(await limitByUser(POLICIES.contestCreate, viewer.id))) return { error: SLOW_DOWN, values };
  const now = new Date();
  const { startsAt, endsAt } = contestWindowFor(parsed.data.window, now);
  let id: string;
  try {
    id = (
      await createContest(await getReadyDb(), {
        kind: "tournament",
        name: parsed.data.name,
        createdBy: viewer.id,
        groupId: parsed.data.groupId,
        visibility: "group",
        leagues: leaguesOf(parsed.data.league),
        startsAt,
        endsAt,
        now,
      })
    ).id;
  } catch (e) {
    return { error: contestError(e), values };
  }
  revalidatePath("/", "layout");
  redirect(`/contests/${id}`);
}
