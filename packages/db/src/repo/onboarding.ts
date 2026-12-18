import { deriveChecklist, emptyStarterFacts, type StarterChecklist, type StarterFacts } from "@alg/core";
import { eq, sql } from "drizzle-orm";
import type { Db } from "../client";
import { follows, groupMembers, reactions, userOnboarding } from "../schema";

const rowsOf = <T>(res: unknown): T[] => (Array.isArray(res) ? res : (res as { rows: T[] }).rows) as T[];

/** Idempotent: the first call stamps the time, later calls keep it. */
export async function markOddsGuideRead(db: Db, userId: string, now: Date): Promise<void> {
  await db
    .insert(userOnboarding)
    .values({ userId, oddsGuideReadAt: now })
    .onConflictDoUpdate({
      target: userOnboarding.userId,
      set: { oddsGuideReadAt: sql`coalesce(${userOnboarding.oddsGuideReadAt}, ${now.toISOString()}::timestamptz)` },
    });
}

export async function dismissStarterChecklist(db: Db, userId: string, now: Date): Promise<void> {
  await db
    .insert(userOnboarding)
    .values({ userId, checklistDismissedAt: now })
    .onConflictDoUpdate({
      target: userOnboarding.userId,
      set: { checklistDismissedAt: sql`coalesce(${userOnboarding.checklistDismissedAt}, ${now.toISOString()}::timestamptz)` },
    });
}

/** Everything the Starter checklist reads, from existing tables plus the two onboarding flags. */
export async function getStarterFacts(db: Db, userId: string): Promise<StarterFacts & { dismissed: boolean }> {
  const facts = emptyStarterFacts();
  const [flags] = await db.select().from(userOnboarding).where(eq(userOnboarding.userId, userId));
  const legCounts = rowsOf<{ legs: number; n: number }>(
    await db.execute(sql`
      select l.c::int as legs, count(*)::int as n from (
        select b.id, count(bl.id) as c from bets b join bet_legs bl on bl.bet_id = b.id
        where b.user_id = ${userId} group by b.id
      ) l group by l.c
    `),
  );
  for (const r of legCounts) {
    if (r.legs === 1) facts.singleBets += r.n;
    else facts.multiLegBets += r.n;
  }
  const [g] = await db.select({ n: sql<number>`count(*)::int` }).from(groupMembers).where(eq(groupMembers.userId, userId));
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(reactions).where(eq(reactions.userId, userId));
  const [f] = await db.select({ n: sql<number>`count(*)::int` }).from(follows).where(eq(follows.followerId, userId));
  facts.readOddsGuide = flags?.oddsGuideReadAt != null;
  facts.groups = g?.n ?? 0;
  facts.reactionsGiven = r?.n ?? 0;
  facts.following = f?.n ?? 0;
  return { ...facts, dismissed: flags?.checklistDismissedAt != null };
}

export async function getStarterChecklist(db: Db, userId: string): Promise<StarterChecklist & { dismissed: boolean }> {
  const { dismissed, ...facts } = await getStarterFacts(db, userId);
  return { ...deriveChecklist(facts), dismissed };
}
