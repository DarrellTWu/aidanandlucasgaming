import { describe, expect, it } from "vitest";
import {
  DEFAULT_NOTIFICATION_PREFS,
  NOTIFICATION_KINDS,
  formatNotification,
  groupNotificationsByDay,
  isCategoryEnabled,
  isNotificationKind,
  notificationCategory,
} from "./notifications";
import { dayIdFor } from "./season";

describe("notification registry", () => {
  it("formats every kind with a title from an empty payload without throwing", () => {
    for (const k of NOTIFICATION_KINDS) {
      const c = formatNotification(k, {});
      expect(c.title.length).toBeGreaterThan(0);
    }
  });

  it("describes settled bets", () => {
    expect(formatNotification("bet_settled", { status: "won", stake: 100, payout: 250 })).toEqual({
      title: "Your bet won",
      body: "+150 coins profit (paid 250 coins on 100 coins).",
    });
    expect(formatNotification("bet_settled", { status: "lost", stake: 1 }).title).toBe("Your bet lost");
    expect(formatNotification("bet_settled", { status: "push", stake: 50 }).body).toContain("returned");
    expect(formatNotification("bet_settled", { status: "void", stake: 50 }).title).toBe("Your bet was voided");
    expect(formatNotification("bet_settled", { status: "won", roundRobin: true, count: 6, stake: 600, payout: 900 }).title).toBe(
      "Your round robin (6 parlays) won",
    );
  });

  it("formats ranks, duels, pools and brackets", () => {
    expect(formatNotification("contest_finished", { name: "NBA Night", rank: 2, entrants: 9 }).body).toBe("You placed 2nd of 9.");
    expect(formatNotification("contest_finished", { name: "D", rank: 3, entrants: 4 }).body).toBe("You placed 3rd of 4.");
    expect(formatNotification("contest_finished", { name: "D", rank: 11 }).body).toBe("You placed 11th.");
    expect(formatNotification("contest_finished", { name: "Duel", duelResult: "won", opponentName: "Ann" }).title).toBe("You won Duel");
    expect(formatNotification("duel_challenge", { fromName: "Ann", name: "Tonight duel" }).title).toBe("Ann challenged you to a duel");
    expect(formatNotification("pool_eliminated", { name: "NFL Survivor", roundLabel: "Week 3" }).body).toContain("Week 3");
    expect(formatNotification("pool_finished", { name: "P", won: true }).body).toBe("You won it.");
    expect(formatNotification("bracket_result", { bracketName: "B", roundLabel: "Semifinal", advanced: true, opponentName: "Zed" }).title).toBe("B: you advance");
    expect(formatNotification("bracket_result", { bracketName: "B", champion: true, roundLabel: "Final" }).title).toBe("You won B");
  });

  it("formats social and achievement kinds", () => {
    expect(formatNotification("followed", { name: "Ann" }).title).toBe("Ann followed you");
    expect(formatNotification("tailed", { name: "Ann", mode: "fade" }).title).toBe("Ann faded your pick");
    expect(formatNotification("achievement", { name: "Rookie" }).title).toBe("Badge earned: Rookie");
    expect(formatNotification("referral_rookie", { name: "Ann", xp: 100 }).title).toBe("Ann finished their rookie quests: +100 XP");
    expect(notificationCategory("referral_rookie")).toBe("social");
    expect(formatNotification("level_up", { level: 5, unlocks: "New: Frame: Rookie." })).toEqual({ title: "Level 5 reached", body: "New: Frame: Rookie." });
    expect(notificationCategory("level_up")).toBe("achievements");
    expect(formatNotification("group_join", { name: "Ann", groupName: "Crew" }).title).toBe("Ann joined Crew");
  });

  it("falls back for unknown kinds", () => {
    expect(formatNotification("nope", {})).toEqual({ title: "New notification", body: "" });
    expect(isNotificationKind("followed")).toBe(true);
    expect(isNotificationKind("toString")).toBe(false);
  });

  it("maps kinds to categories and honours prefs (missing means on)", () => {
    expect(notificationCategory("bet_settled")).toBe("bets");
    expect(notificationCategory("pool_finished")).toBe("competitions");
    expect(notificationCategory("tailed")).toBe("social");
    expect(notificationCategory("recap_ready")).toBe("achievements");
    expect(isCategoryEnabled(null, "followed")).toBe(true);
    expect(isCategoryEnabled({ social: false }, "followed")).toBe(false);
    expect(isCategoryEnabled({ social: false }, "bet_settled")).toBe(true);
    expect(isCategoryEnabled(DEFAULT_NOTIFICATION_PREFS, "achievement")).toBe(true);
  });

  it("groups by book day", () => {
    const now = new Date("2026-12-18T15:00:00Z");
    const items = [
      { id: 1, createdAt: new Date("2026-12-18T13:00:00Z") },
      { id: 2, createdAt: new Date("2026-12-17T13:00:00Z") },
    ];
    const g = groupNotificationsByDay(items, now, dayIdFor);
    expect(g.today.map((i) => i.id)).toEqual([1]);
    expect(g.earlier.map((i) => i.id)).toEqual([2]);
  });
});
