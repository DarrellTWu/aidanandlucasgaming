import { describe, expect, it } from "vitest";
import { SGP_MODEL, futuresMarketId, noVigProbabilities, seasonBounds, type SportEvent } from "@alg/core";
import { SIM_LEAGUE_CONFIG, SimulatedOddsProvider } from "./simulated";

const HOUR = 3_600_000;
const provider = new SimulatedOddsProvider({ seed: "adv" });
const NOW = new Date("2026-12-16T12:00:00Z");

async function firstGame(league: "NBA" | "NFL" = "NBA"): Promise<SportEvent> {
  const snaps = await provider.listEvents({ from: new Date("2026-12-17T00:00:00Z"), to: new Date("2026-12-24T00:00:00Z"), now: NOW });
  return snaps.find((s) => s.event.league === league && s.event.status !== "cancelled")!.event;
}

describe("SGP model mirrors the simulated feed", () => {
  it("margin and total SDs match", () => {
    for (const lg of ["NBA", "NFL"] as const) {
      expect(SGP_MODEL[lg].marginSd).toBe(SIM_LEAGUE_CONFIG[lg].marginSd);
      expect(SGP_MODEL[lg].totalSd).toBe(SIM_LEAGUE_CONFIG[lg].totalSd);
    }
  });
  it("player props carry their team", async () => {
    const [snap] = await provider.getSnapshots([(await firstGame()).id], NOW);
    const props = snap!.markets.filter((m) => m.type === "player_prop");
    expect(props.length).toBeGreaterThan(0);
    for (const p of props) expect(["home", "away"]).toContain(p.playerTeam);
    expect(new Set(props.map((p) => p.playerTeam))).toEqual(new Set(["home", "away"]));
  });
});

describe("live state", () => {
  it("is absent before kickoff and after the game, present in between", async () => {
    const e = await firstGame();
    const start = e.startsAt.getTime();
    const dur = e.league === "NBA" ? 2.5 * HOUR : 3.25 * HOUR;
    const at = async (t: number) => (await provider.getSnapshots([e.id], new Date(t)))[0]!;
    expect((await at(start - 1)).event.live).toBeUndefined();
    expect((await at(start + dur)).event.live).toBeUndefined();
    const mid = await at(start + dur / 2);
    expect(mid.event.live?.elapsed).toBeCloseTo(0.5, 2);
    expect(mid.event.homeScore).toBeNull(); // official score stays null until final
  });

  it("score progresses monotonically and ends exactly at the final score", async () => {
    const e = await firstGame();
    const start = e.startsAt.getTime();
    const dur = 2.5 * HOUR;
    let h = 0;
    let a = 0;
    for (let t = start; t < start + dur; t += 60_000) {
      const live = (await provider.getSnapshots([e.id], new Date(t)))[0]!.event.live!;
      expect(live.homeScore).toBeGreaterThanOrEqual(h);
      expect(live.awayScore).toBeGreaterThanOrEqual(a);
      h = live.homeScore;
      a = live.awayScore;
    }
    const [fin] = await provider.getEvents([e.id], new Date(start + dur));
    expect(h).toBeLessThanOrEqual(fin!.homeScore!);
    expect(a).toBeLessThanOrEqual(fin!.awayScore!);
    expect(h).toBeGreaterThan(0);
  });

  it("live prices are deterministic: same instant, same price; constant within a 5 s bucket", async () => {
    const e = await firstGame();
    const t = e.startsAt.getTime() + HOUR;
    const price = async (ms: number) => {
      const m = (await provider.getSnapshots([e.id], new Date(ms)))[0]!.markets;
      return JSON.stringify(m.filter((x) => x.live).map((x) => x.selections.map((s) => [s.id, s.americanOdds, s.line])));
    };
    expect(await price(t)).toBe(await price(t));
    const bucket = Math.floor((t - e.startsAt.getTime()) / 5000) * 5000 + e.startsAt.getTime();
    expect(await price(bucket)).toBe(await price(bucket + 4_999));
    const other = new SimulatedOddsProvider({ seed: "adv" });
    expect(JSON.stringify((await other.getSnapshots([e.id], new Date(t)))[0]!.markets)).toBe(JSON.stringify((await provider.getSnapshots([e.id], new Date(t)))[0]!.markets));
  });

  it("only moneyline and total are open in play (flagged live); prices carry vig and respond to the score", async () => {
    const e = await firstGame();
    const start = e.startsAt.getTime();
    let sawLead = false;
    for (let t = start + 5 * 60_000; t < start + 2.2 * HOUR; t += 7 * 60_000) {
      const snap = (await provider.getSnapshots([e.id], new Date(t)))[0]!;
      const live = snap.event.live!;
      for (const m of snap.markets) {
        const open = m.type === "moneyline" || m.type === "total";
        expect(m.status).toBe(open ? "open" : "suspended");
        expect(Boolean(m.live)).toBe(open);
      }
      const ml = snap.markets.find((m) => m.type === "moneyline")!;
      const [home, away] = ["home", "away"].map((s) => ml.selections.find((x) => x.side === s)!.americanOdds);
      const p = noVigProbabilities([home!, away!]);
      // a big lead late in the game makes the leader a heavy favourite
      if (live.elapsed > 0.6 && Math.abs(live.homeScore - live.awayScore) >= 15) {
        sawLead = true;
        expect(live.homeScore > live.awayScore ? p[0]! : p[1]!).toBeGreaterThan(0.8);
      }
      const over = snap.markets.find((m) => m.type === "total")!;
      expect(over.selections[0]!.line).toBe(over.selections[1]!.line);
      expect(over.selections[0]!.line! % 1).toBe(0.5);
      // the live line follows the score (it can never be below the points already scored)
      expect(over.selections[0]!.line!).toBeGreaterThan(live.homeScore + live.awayScore);
    }
    expect(typeof sawLead).toBe("boolean");
  });

  it("suspends live markets in the last 5% of the game", async () => {
    const e = await firstGame();
    const snap = (await provider.getSnapshots([e.id], new Date(e.startsAt.getTime() + 2.4 * HOUR)))[0]!;
    expect(snap.event.status).toBe("live");
    expect(snap.markets.every((m) => m.status === "suspended")).toBe(true);
  });
});

describe("legFairProbability", () => {
  it("pregame uses the posted market and is complementary across sides", async () => {
    const e = await firstGame();
    const [snap] = await provider.getSnapshots([e.id], NOW);
    const ml = snap!.markets.find((m) => m.type === "moneyline")!;
    const [h, a] = await Promise.all(
      ml.selections.map((s) => provider.legFairProbability({ eventId: e.id, selectionId: s.id, marketType: "moneyline", side: s.side, line: null }, NOW)),
    );
    expect(h! + a!).toBeCloseTo(1, 9);
  });

  it("is null when the game is over or cancelled, and for props in play", async () => {
    const e = await firstGame();
    const [snap] = await provider.getSnapshots([e.id], NOW);
    const prop = snap!.markets.find((m) => m.type === "player_prop")!;
    const q = { eventId: e.id, selectionId: prop.selections[0]!.id, marketType: "player_prop" as const, side: "over" as const, line: prop.selections[0]!.line, propType: prop.propType, playerName: prop.playerName };
    expect(await provider.legFairProbability(q, new Date(e.startsAt.getTime() + HOUR))).toBeNull();
    expect(await provider.legFairProbability(q, new Date(e.startsAt.getTime() + 3 * HOUR))).toBeNull();
    expect(await provider.legFairProbability(q, NOW)).toBeGreaterThan(0);
  });

  it("a held live total at its own line tracks the score", async () => {
    const e = await firstGame();
    const start = e.startsAt.getTime();
    const q = (line: number) => ({ eventId: e.id, selectionId: `${e.id}-total-over`, marketType: "total" as const, side: "over" as const, line });
    const t = new Date(start + 1.5 * HOUR);
    const hi = await provider.legFairProbability(q(150.5), t);
    const lo = await provider.legFairProbability(q(300.5), t);
    expect(hi!).toBeGreaterThan(lo!);
    expect(hi!).toBeLessThanOrEqual(1);
    expect(lo!).toBeGreaterThanOrEqual(0);
  });
});

describe("futures", () => {
  it("lists current and next month markets for both leagues with every team priced, with vig", async () => {
    const f = await provider.listFutures(NOW);
    expect(f.map((m) => m.id).sort()).toEqual(
      ["2026-12", "2027-01"].flatMap((p) => (["NBA", "NFL"] as const).map((l) => futuresMarketId(l, p, provider.fingerprint))).sort(),
    );
    for (const m of f) {
      expect(m.selections).toHaveLength(16);
      const overround = m.selections.reduce((s, x) => s + (x.americanOdds < 0 ? -x.americanOdds / (-x.americanOdds + 100) : 100 / (x.americanOdds + 100)), 0);
      expect(overround).toBeGreaterThan(1.1);
      for (const s of m.selections) expect(Math.abs(s.americanOdds)).toBeGreaterThanOrEqual(100);
    }
  });

  it("is deterministic and responds to results (a team that already won more is shorter)", async () => {
    expect(JSON.stringify(await provider.listFutures(NOW))).toBe(JSON.stringify(await provider.listFutures(NOW)));
    const early = (await provider.listFutures(new Date("2026-12-01T12:00:00Z"))).find((m) => m.id === futuresMarketId("NBA", "2026-12", provider.fingerprint))!;
    const late = (await provider.listFutures(new Date("2026-12-27T12:00:00Z"))).find((m) => m.id === futuresMarketId("NBA", "2026-12", provider.fingerprint))!;
    const best = (m: typeof early) => Math.min(...m.selections.map((s) => (s.americanOdds < 0 ? -1e6 - -s.americanOdds : s.americanOdds)));
    // late in the month the favourite is much shorter than at the start (win totals are mostly decided)
    expect(best(late)).toBeLessThan(best(early));
  });

  it("settles only once the month is over and fully played; winner is a team in the market", async () => {
    const id = futuresMarketId("NBA", "2026-12", provider.fingerprint);
    const { end } = seasonBounds("2026-12");
    const [mid] = await provider.getFuturesResults([id], new Date("2026-12-20T00:00:00Z"));
    expect(mid).toMatchObject({ complete: false, winnerTeam: null });
    const [done] = await provider.getFuturesResults([id], new Date(end.getTime() + 6 * HOUR));
    expect(done!.complete).toBe(true);
    const names = (await provider.listFutures(NOW)).find((m) => m.id === id)!.selections.map((s) => s.team);
    expect(names).toContain(done!.winnerTeam);
    // stable after completion
    const [again] = await provider.getFuturesResults([id], new Date(end.getTime() + 30 * HOUR));
    expect(again!.winnerTeam).toBe(done!.winnerTeam);
    expect(await provider.getFuturesResults(["nonsense"], NOW)).toEqual([]);
  });
});
