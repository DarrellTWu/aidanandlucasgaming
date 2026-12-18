import { describe, expect, it } from "vitest";
import { MISSION_TEMPLATES, drawMission, emptyMissionFacts, missionTemplate, missionView, seededRandom } from "./missions";

describe("mission pool", () => {
  it("has about fifteen templates across the four categories with unique ids", () => {
    expect(MISSION_TEMPLATES.length).toBeGreaterThanOrEqual(15);
    expect(new Set(MISSION_TEMPLATES.map((t) => t.id)).size).toBe(MISSION_TEMPLATES.length);
    expect(new Set(MISSION_TEMPLATES.map((t) => t.category))).toEqual(new Set(["variety", "competition", "social", "volume"]));
    for (const t of MISSION_TEMPLATES) expect(t.target).toBeGreaterThan(0);
  });

  it("evaluates progress from facts and caps it at the target", () => {
    const f = { ...emptyMissionFacts(), parlays: 5, leaguesBet: 1, betsByLeague: { NFL: 0, NBA: 2 } };
    expect(missionView({ templateId: "parlays_three", league: null }, f)).toMatchObject({ progress: 3, target: 3, done: true });
    expect(missionView({ templateId: "both_leagues", league: null }, f)).toMatchObject({ progress: 1, done: false });
    expect(missionView({ templateId: "sport_bets", league: "NBA" }, f)).toMatchObject({ progress: 2, target: 3, title: "Place 3 NBA bets" });
    expect(missionView({ templateId: "gone", league: null }, f)).toBeNull();
    expect(missionTemplate("underdog_hit")!.title(null)).toContain("+150");
  });
});

describe("drawMission", () => {
  it("is deterministic for a seed and varies across seeds", () => {
    expect(drawMission("u1:0", "NBA")).toEqual(drawMission("u1:0", "NBA"));
    const draws = new Set(Array.from({ length: 60 }, (_, i) => drawMission(`u1:${i}`, null).templateId));
    expect(draws.size).toBeGreaterThan(8);
    const r = seededRandom("x");
    const a = [r(), r(), r()];
    const r2 = seededRandom("x");
    expect([r2(), r2(), r2()]).toEqual(a);
  });

  it("never draws an excluded template", () => {
    const held = MISSION_TEMPLATES.slice(0, 16).map((t) => ({ templateId: t.id, league: null }));
    for (let i = 0; i < 40; i++) expect(drawMission(`s${i}`, "NFL", held).templateId).toBe(MISSION_TEMPLATES[16]!.id);
  });

  it("weights sport missions toward the main sport", () => {
    let main = 0;
    let sport = 0;
    for (let i = 0; i < 600; i++) {
      const k = drawMission(`w${i}`, "NFL");
      if (k.league) {
        sport++;
        if (k.league === "NFL") main++;
      }
    }
    expect(sport).toBeGreaterThan(0);
    expect(main / sport).toBeGreaterThan(0.75); // 70% main + half of the rest by chance
    let sportNoMain = 0;
    for (let i = 0; i < 600; i++) if (drawMission(`w${i}`, null).league) sportNoMain++;
    expect(sport).toBeGreaterThan(sportNoMain);
  });
});
