// Calibration of the in-play markets against the feed's own results (audit P-12 "recommended CI test", live rows).
// Every strategy below sees only what a player sees: the live state (score, clock) and the posted live prices.
// If the live score carried information the price ignores (audit D-01/L-01: the score was a scaled copy of the
// final; P-01: the score lagged the clock), some strategy here would beat the hold. Uses a fixed seed that is not
// a production seed; deterministic, so the numbers are stable from run to run.
import { describe, expect, it } from "vitest";
import { gradeLeg, type LegResult, type Market, type Selection, type SportEvent } from "@alg/core";
import { SimulatedOddsProvider } from "./simulated";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const DURATION: Record<SportEvent["league"], number> = { NBA: 2.5 * HOUR, NFL: 3.25 * HOUR };
/** Expected return of a bet at the book's 4.5% overround: the hold the live markets are configured for. */
const TARGET = 1 / 1.045 - 1;
const SAMPLES_PER_GAME = 4;

const provider = new SimulatedOddsProvider({ seed: "calibration-ci-fixed-seed-not-used-in-production" });
const FROM = new Date("2027-01-01T00:00:00Z");
const TO = new Date(FROM.getTime() + 540 * DAY);

const decimal = (odds: number): number => (odds < 0 ? 1 + 100 / -odds : 1 + odds / 100);
const profit = (r: LegResult, odds: number): number => (r === "won" ? decimal(odds) - 1 : r === "lost" ? -1 : 0);

interface Tally {
  n: number;
  sum: number;
  /** total return per game, for a standard error clustered by game */
  games: Map<string, number>;
}
const tallies = new Map<string, Tally>();
function record(key: string, game: string, r: number): void {
  const t = tallies.get(key) ?? { n: 0, sum: 0, games: new Map() };
  t.n++;
  t.sum += r;
  t.games.set(game, (t.games.get(game) ?? 0) + r);
  tallies.set(key, t);
}
function summary(key: string): { n: number; ev: number; se: number } {
  const t = tallies.get(key);
  if (!t) throw new Error(`no bets for ${key}`);
  const ev = t.sum / t.n;
  // Cluster-robust standard error (bets on the same game are not independent): per-game residual sums,
  // approximating each game's bet count by the mean.
  const perGame = t.n / t.games.size;
  let resid = 0;
  for (const g of t.games.values()) resid += (g - ev * perGame) ** 2;
  return { n: t.n, ev, se: Math.sqrt(resid) / t.n };
}

function grade(final: SportEvent, m: Market, s: Selection): number {
  const r = gradeLeg(
    { selectionId: s.id, eventId: final.id, marketType: m.type, side: s.side, americanOdds: s.americanOdds, line: s.line },
    final,
  );
  if (r === null) throw new Error(`ungraded ${final.id}`);
  return profit(r, s.americanOdds);
}

async function collect(): Promise<void> {
  const finals = (await provider.listEvents({ from: FROM, to: TO, now: new Date(TO.getTime() + 2 * DAY) })).filter(
    (s) => s.event.status === "final",
  );
  let k = 0;
  for (const { event: final } of finals) {
    const start = final.startsAt.getTime();
    for (let j = 0; j < SAMPLES_PER_GAME; j++) {
      // low-discrepancy elapsed fraction in [0, 0.95): live markets suspend after that
      const x = ((k++ * 0.6180339887498949) % 1) * 0.95;
      const [snap] = await provider.getSnapshots([final.id], new Date(start + x * DURATION[final.league]));
      const live = snap!.event.live!;
      const L = final.league;
      for (const m of snap!.markets) {
        if (!m.live || m.status !== "open") continue;
        const [a, b] = m.selections as [Selection, Selection];
        const naive = k % 2 === 0 ? a : b;
        record(`${L} live ${m.type} naive`, final.id, grade(final, m, naive));
        for (const s of m.selections) record(`${L} live ${m.type} ${s.side}`, final.id, grade(final, m, s));
        if (m.type === "total" && live.elapsed > 0.05) {
          // audit D-01 estimator: project the final total from the score so far
          const projected = (live.homeScore + live.awayScore) / live.elapsed;
          const pick = m.selections.find((s) => s.side === (projected > s.line! ? "over" : "under"))!;
          record(`${L} live total projection`, final.id, grade(final, m, pick));
          // and its mirror: fade the projection
          const fade = m.selections.find((s) => s !== pick)!;
          record(`${L} live total fade-projection`, final.id, grade(final, m, fade));
        }
        if (m.type === "moneyline" && live.homeScore !== live.awayScore) {
          const leader = live.homeScore > live.awayScore ? "home" : "away";
          for (const s of m.selections) record(`${L} live moneyline ${s.side === leader ? "leader" : "trailer"}`, final.id, grade(final, m, s));
        }
      }
    }
  }
}

describe("live market calibration (visible state only)", async () => {
  await collect();

  const totalStrategies = ["naive", "over", "under", "projection", "fade-projection"];
  // NBA has ~4x the games of NFL, so its band is tighter.
  const band = { NBA: 0.025, NFL: 0.05 } as const;

  for (const league of ["NBA", "NFL"] as const) {
    for (const strategy of totalStrategies) {
      it(`${league} live total, ${strategy}: return within ${band[league] * 100} pts of the ${(-TARGET * 100).toFixed(1)}% hold, never +EV`, () => {
        const { n, ev, se } = summary(`${league} live total ${strategy}`);
        const msg = `return ${(ev * 100).toFixed(1)}% +/- ${(2 * se * 100).toFixed(1)} over ${n} bets`;
        expect(n).toBeGreaterThan(league === "NBA" ? 5000 : 1000);
        expect(ev, msg).toBeGreaterThan(TARGET - band[league]);
        expect(ev, msg).toBeLessThan(TARGET + band[league]);
        expect(ev, msg).toBeLessThan(0);
        // NBA has the sample for it: even the optimistic end of a 2-standard-error interval is no real edge.
        if (league === "NBA") expect(ev + 2 * se, msg).toBeLessThan(0.01);
      });
    }

    it(`${league} live moneyline: no visible-state side is +EV`, () => {
      for (const strategy of ["naive", "home", "away", "leader", "trailer"]) {
        const { n, ev } = summary(`${league} live moneyline ${strategy}`);
        expect(ev, `${strategy}: return ${(ev * 100).toFixed(1)}% over ${n} bets`).toBeLessThan(0);
      }
    });
  }
});
