import { describe, expect, it } from "vitest";
import {
  AVATARS,
  QUESTS,
  QUEST_TOTAL_XP,
  UNLOCKS,
  canEquip,
  deriveQuests,
  emptyQuestFacts,
  fandomSlots,
  finishXp,
  levelForXp,
  levelProgress,
  shownFandom,
  teamCode,
  teamIdFor,
  unlocksAtLevel,
  xpForLevel,
  xpToNext,
} from "./index";

describe("level curve", () => {
  it("matches the spec totals", () => {
    expect(xpToNext(1)).toBe(100);
    expect(xpToNext(4)).toBe(250);
    expect(xpToNext(19)).toBe(1000);
    expect(xpForLevel(5)).toBe(700);
    expect(xpForLevel(10)).toBe(2700);
    expect(xpForLevel(20)).toBe(10450);
    expect(xpForLevel(50)).toBe(63700);
  });
  it("levelForXp inverts xpForLevel and has no cap", () => {
    expect(levelForXp(0)).toBe(1);
    expect(levelForXp(99)).toBe(1);
    expect(levelForXp(100)).toBe(2);
    expect(levelForXp(699)).toBe(4);
    expect(levelForXp(700)).toBe(5);
    expect(levelForXp(10_000_000)).toBeGreaterThan(600);
    for (let l = 1; l <= 300; l++) { expect(levelForXp(xpForLevel(l))).toBe(l); expect(levelForXp(xpForLevel(l) - 1)).toBe(Math.max(1, l - 1)); }
  });
  it("levelProgress reports progress inside the level", () => {
    const p = levelProgress(150);
    expect(p).toMatchObject({ level: 2, into: 50, needed: 150 });
    expect(p.fraction).toBeCloseTo(1 / 3);
    expect(levelProgress(70_000)).toMatchObject({ level: 52 }); // no cap
  });
});

describe("quests", () => {
  it("has 7 quests totalling 800 XP, which lands at level 5", () => {
    expect(QUESTS).toHaveLength(7);
    expect(QUEST_TOTAL_XP).toBe(800);
    expect(levelForXp(QUEST_TOTAL_XP)).toBe(5);
  });
  it("quest 1 completes when a main sport is picked, not by teams alone", () => {
    expect(deriveQuests({ ...emptyQuestFacts(), fandomPicks: 2 }).quests[0]!.done).toBe(false);
    expect(deriveQuests({ ...emptyQuestFacts(), mainPicked: true }).quests[0]!.done).toBe(true);
  });
  it("derives done flags from facts", () => {
    const empty = deriveQuests(emptyQuestFacts());
    expect(empty.doneCount).toBe(0);
    const f = { ...emptyQuestFacts(), fandomPicks: 1, mainPicked: true, bets: 2, readOddsGuide: true };
    const line = deriveQuests(f);
    expect(line.quests.filter((q) => q.done).map((q) => q.id)).toEqual(["pick_teams", "learn_odds", "first_bet"]);
    expect(line.earnedXp).toBe(350);
    const all = deriveQuests({ fandomPicks: 2, mainPicked: true, readOddsGuide: true, bets: 3, multiLegBets: 1, leaderboardVisited: true, competitionEntries: 1, groups: 1 });
    expect(all.complete).toBe(true);
    expect(all.earnedXp).toBe(800);
  });
});

describe("finishXp", () => {
  it("pays the winner and the top tenth, only in fields of 4+", () => {
    expect(finishXp(1, 20, 500, 200, 0.1, 4)).toBe(500);
    expect(finishXp(2, 20, 500, 200, 0.1, 4)).toBe(200);
    expect(finishXp(3, 20, 500, 200, 0.1, 4)).toBe(0);
    expect(finishXp(2, 4, 500, 200, 0.1, 4)).toBe(0);
    expect(finishXp(1, 3, 500, 200, 0.1, 4)).toBe(0);
  });
});

describe("cosmetics", () => {
  it("has 8 starter and 8 arcade avatars", () => {
    expect(AVATARS.filter((a) => a.pack === "Starter")).toHaveLength(8);
    expect(AVATARS.filter((a) => a.pack === "Arcade")).toHaveLength(8);
  });
  it("gates equipping by level", () => {
    expect(canEquip("avatar", "star", 1)).toBe(true);
    expect(canEquip("avatar", "crown", 2)).toBe(false);
    expect(canEquip("avatar", "crown", 3)).toBe(true);
    expect(canEquip("frame", "rookie", 3)).toBe(false);
    expect(canEquip("frame", "rookie", 4)).toBe(true);
    expect(canEquip("title", "nope", 50)).toBe(false);
  });
  it("lists unlocks by level, sorted", () => {
    expect(unlocksAtLevel(3).filter((u) => u.kind === "avatar")).toHaveLength(8);
    expect(unlocksAtLevel(2).map((u) => u.kind)).toEqual(["fandom"]);
    const levels = UNLOCKS.map((u) => u.level);
    expect(levels).toEqual([...levels].sort((a, b) => a - b));
  });
});

describe("fandom", () => {
  it("slots by level", () => {
    expect([1, 2, 4, 5, 30].map(fandomSlots)).toEqual([0, 1, 1, 2, 2]);
    expect(shownFandom(["a", "b", "c"], 5)).toEqual(["a", "b"]);
    expect(shownFandom(["a", "b"], 1)).toEqual([]);
  });
  it("team ids and codes", () => {
    expect(teamIdFor("Harbor City Riptide")).toBe("harbor-city-riptide");
    expect(teamCode("Harbor City Riptide")).toBe("HCR");
    expect(teamCode("Stardust Comets")).toBe("SC" + "T");
  });
  it("award cosmetics need an active grant, not a level", () => {
    expect(canEquip("title", "grinder", 99)).toBe(false);
    expect(canEquip("title", "grinder", 1, new Set(["title:grinder"]))).toBe(true);
    expect(canEquip("frame", "marathon", 1, new Set(["title:grinder"]))).toBe(false);
    expect(UNLOCKS.some((u) => u.id === "grinder" || u.id === "marathon")).toBe(false);
  });
});
