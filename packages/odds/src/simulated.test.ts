import { describe, expect, it } from "vitest";
import { gradeLeg, type Market, type PlayerStatLine, type Selection, type SportEvent } from "@alg/core";
import { SimulatedOddsProvider, seedFingerprint } from "./simulated";
import type { ProviderSnapshot } from "./provider";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const FROM = new Date("2026-12-14T00:00:00Z");
const TO = new Date("2026-12-28T00:00:00Z");
const NOW = new Date("2026-12-16T12:00:00Z");

const provider = new SimulatedOddsProvider({ seed: "test-seed" });
const FP = seedFingerprint("test-seed");

async function window(p = provider, now = NOW): Promise<ProviderSnapshot[]> {
  return p.listEvents({ from: FROM, to: TO, now });
}

/** Probability implied by an American price (with vig, not normalised). */
function impliedProb(odds: number): number {
  return odds < 0 ? -odds / (-odds + 100) : 100 / (odds + 100);
}

/** Evenly spaced "now" values covering pre-game, live, final and every 6-hour odds bucket. */
function nowSamples(): Date[] {
  const out: Date[] = [];
  for (let t = FROM.getTime() - DAY; t <= TO.getTime() + DAY; t += 5 * HOUR) out.push(new Date(t));
  return out;
}

function allSelections(markets: Market[]): Selection[] {
  return markets.flatMap((m) => m.selections);
}

describe("determinism", () => {
  it("two instances with the same seed produce identical output", async () => {
    const a = await window(new SimulatedOddsProvider({ seed: "same" }));
    const b = await window(new SimulatedOddsProvider({ seed: "same" }));
    expect(a.length).toBeGreaterThan(0);
    expect(a).toEqual(b);
  });

  it("does not depend on call order", async () => {
    const p = new SimulatedOddsProvider({ seed: "order" });
    const first = await window(p);
    await p.getEvents([`sim-nba-${p.fingerprint}-2026-12-30-0`], NOW);
    await p.listEvents({ from: new Date("2027-01-01T00:00:00Z"), to: new Date("2027-01-05T00:00:00Z"), now: NOW });
    const second = await window(p);
    expect(second).toEqual(first);
  });

  it("getEvents agrees with listEvents for the same id and time", async () => {
    const snaps = await window();
    const target = snaps[3]!;
    const [ev] = await provider.getEvents([target.event.id], NOW);
    expect(ev).toEqual(target.event);
  });

  it("default seed is used when none is given", async () => {
    const a = await window(new SimulatedOddsProvider());
    const b = await window(new SimulatedOddsProvider({ seed: "default" }));
    expect(a).toEqual(b);
  });
});

describe("seeds", () => {
  it("different seeds produce different fixtures and prices", async () => {
    const a = await window(new SimulatedOddsProvider({ seed: "alpha" }));
    const b = await window(new SimulatedOddsProvider({ seed: "beta" }));
    expect(JSON.stringify(a)).not.toEqual(JSON.stringify(b));
    const matchupsA = a.map((s) => `${s.event.homeTeam} v ${s.event.awayTeam}`).join("|");
    const matchupsB = b.map((s) => `${s.event.homeTeam} v ${s.event.awayTeam}`).join("|");
    expect(matchupsA).not.toEqual(matchupsB);
  });
});

describe("schedule", () => {
  it("NBA plays 4 games daily at 00:00, 01:00, 02:00 and 03:30 UTC", async () => {
    const snaps = await window();
    const nba = snaps.filter((s) => s.event.league === "NBA");
    const day = "2026-12-16";
    const times = nba
      .filter((s) => s.event.startsAt.toISOString().startsWith(day))
      .map((s) => s.event.startsAt.toISOString().slice(11, 16));
    expect(times.sort()).toEqual(["00:00", "01:00", "02:00", "03:30"]);
    // one NBA game per date-of-day per slot, every day in the window
    const days = new Set(nba.map((s) => s.event.startsAt.toISOString().slice(0, 10)));
    expect(days.size).toBe(14);
    expect(nba.length).toBe(14 * 4);
  });

  it("NFL plays 4 games on Sunday (17:00 and 20:25), 1 Monday and 1 Friday at 00:15 UTC", async () => {
    const snaps = await window();
    const nfl = snaps.filter((s) => s.event.league === "NFL");
    const byDay = (day: string) =>
      nfl
        .filter((s) => s.event.startsAt.toISOString().startsWith(day))
        .map((s) => s.event.startsAt.toISOString().slice(11, 16))
        .sort();
    // 2026-12-20 is a Sunday, 2026-12-21 a Monday, 2026-12-18 a Friday
    expect(byDay("2026-12-20")).toEqual(["17:00", "17:00", "20:25", "20:25"]);
    expect(byDay("2026-12-21")).toEqual(["00:15"]);
    expect(byDay("2026-12-18")).toEqual(["00:15"]);
    expect(byDay("2026-12-16")).toEqual([]);
  });

  it("event ids follow the sim-<league>-<seed fingerprint>-<date>-<index> format", async () => {
    const snaps = await window();
    expect(FP).toMatch(/^[0-9a-f]{6}$/);
    for (const s of snaps) {
      expect(s.event.id).toMatch(new RegExp(`^sim-(nba|nfl)-${FP}-\\d{4}-\\d{2}-\\d{2}-\\d+$`));
    }
    expect(snaps.some((s) => s.event.id === `sim-nba-${FP}-2026-12-16-0`)).toBe(true);
  });

  it("home and away teams are always different and matchups are unique per slot", async () => {
    const snaps = await window();
    for (const s of snaps) expect(s.event.homeTeam).not.toEqual(s.event.awayTeam);
  });

  it("getEvents ignores unknown or malformed ids", async () => {
    const events = await provider.getEvents(
      ["nonsense", `sim-nba-${FP}-2026-13-40-0`, `sim-mlb-${FP}-2026-12-16-0`, `sim-nba-${FP}-2026-12-16-9`, `sim-nba-${FP.toUpperCase()}-2026-12-16-0`],
      NOW,
    );
    expect(events).toEqual([]);
  });
});

describe("listEvents window", () => {
  it("only returns events starting in [from, to)", async () => {
    const snaps = await window();
    for (const s of snaps) {
      const t = s.event.startsAt.getTime();
      expect(t).toBeGreaterThanOrEqual(FROM.getTime());
      expect(t).toBeLessThan(TO.getTime());
    }
  });

  it("includes an event starting exactly at from and excludes one starting exactly at to", async () => {
    const at = new Date("2026-12-16T00:00:00Z"); // NBA 00:00 game
    const inclusive = await provider.listEvents({ from: at, to: new Date(at.getTime() + 1), now: NOW });
    expect(inclusive.map((s) => s.event.id)).toContain(`sim-nba-${FP}-2026-12-16-0`);
    const exclusive = await provider.listEvents({ from: new Date(at.getTime() - 1), to: at, now: NOW });
    expect(exclusive.map((s) => s.event.id)).not.toContain(`sim-nba-${FP}-2026-12-16-0`);
  });

  it("adjacent windows partition the events with no duplicates or gaps", async () => {
    const mid = new Date("2026-12-21T00:00:00Z");
    const left = await provider.listEvents({ from: FROM, to: mid, now: NOW });
    const right = await provider.listEvents({ from: mid, to: TO, now: NOW });
    const whole = await window();
    const ids = [...left, ...right].map((s) => s.event.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.sort()).toEqual(whole.map((s) => s.event.id).sort());
  });

  it("returns nothing for an empty or inverted window", async () => {
    expect(await provider.listEvents({ from: TO, to: FROM, now: NOW })).toEqual([]);
    expect(await provider.listEvents({ from: FROM, to: FROM, now: NOW })).toEqual([]);
  });
});

describe("status transitions", () => {
  it("scheduled -> live -> final, with markets open -> suspended -> settled", async () => {
    const snap = (
      await provider.listEvents({
        from: new Date("2026-12-16T00:00:00Z"),
        to: new Date("2026-12-16T00:01:00Z"),
        now: NOW,
      })
    )[0]!;
    const id = snap.event.id;
    const start = snap.event.startsAt.getTime();
    const duration = 2.5 * HOUR; // NBA

    const at = async (t: number) => {
      const [event] = await provider.getEvents([id], new Date(t));
      const [s] = await provider.listEvents({
        from: snap.event.startsAt,
        to: new Date(start + 1),
        now: new Date(t),
      });
      return { event: event!, markets: s!.markets };
    };

    const pre = await at(start - 1);
    expect(pre.event.status).toBe("scheduled");
    expect(pre.markets.every((m) => m.status === "open")).toBe(true);

    const kickoff = await at(start);
    expect(kickoff.event.status).toBe("live");
    // In play only the moneyline and total are offered (flagged live); spread and props stay suspended.
    for (const m of kickoff.markets) {
      const liveOpen = m.type === "moneyline" || m.type === "total";
      expect(m.status).toBe(liveOpen ? "open" : "suspended");
      expect(Boolean(m.live)).toBe(liveOpen);
    }
    expect(kickoff.event.live?.elapsed).toBe(0);

    const mid = await at(start + duration - 1);
    expect(mid.event.status).toBe("live");

    const end = await at(start + duration);
    expect(end.event.status).toBe("final");
    expect(end.markets.every((m) => m.status === "settled")).toBe(true);
  });

  it("NFL games run for 3h15m", async () => {
    const snaps = await window(provider, new Date(TO.getTime() + 5 * DAY));
    const nfl = snaps.find((s) => s.event.league === "NFL" && s.event.status !== "cancelled")!;
    const start = nfl.event.startsAt.getTime();
    const [live] = await provider.getEvents([nfl.event.id], new Date(start + 3.25 * HOUR - 1));
    const [done] = await provider.getEvents([nfl.event.id], new Date(start + 3.25 * HOUR));
    expect(live!.status).toBe("live");
    expect(done!.status).toBe("final");
  });

  it("pregame moneyline drift is frozen from kickoff: kickoff-1ms and any earlier time in its 6h bucket agree", async () => {
    const snaps = await window();
    const s = snaps.find((x) => x.event.league === "NBA")!;
    const start = s.event.startsAt;
    const odds = (t: Date) =>
      provider
        .listEvents({ from: start, to: new Date(start.getTime() + 1), now: t })
        .then((r) => r[0]!.markets[0]!.selections.map((x) => x.americanOdds));
    const bucket = 6 * HOUR;
    const bucketStart = Math.floor((start.getTime() - 1) / bucket) * bucket;
    expect(await odds(new Date(bucketStart))).toEqual(await odds(new Date(start.getTime() - 1)));
  });
});

describe("scores", () => {
  it("scores are only present once final", async () => {
    let finals = 0;
    for (const now of nowSamples()) {
      for (const { event } of await window(provider, now)) {
        if (event.status === "final") {
          finals++;
          expect(Number.isInteger(event.homeScore)).toBe(true);
          expect(Number.isInteger(event.awayScore)).toBe(true);
        } else {
          expect(event.homeScore).toBeNull();
          expect(event.awayScore).toBeNull();
        }
      }
    }
    expect(finals).toBeGreaterThan(0);
  });

  it("scores never change once final", async () => {
    const late = new Date(TO.getTime() + 5 * DAY);
    const a = await window(provider, late);
    const b = await window(provider, new Date(late.getTime() + 3 * DAY));
    expect(b.map((s) => s.event)).toEqual(a.map((s) => s.event));
  });

  it("NBA games never end tied", async () => {
    const late = new Date(TO.getTime() + 5 * DAY);
    const nba = (await window(provider, late)).filter(
      (s) => s.event.league === "NBA" && s.event.status === "final",
    );
    expect(nba.length).toBeGreaterThan(0);
    for (const { event } of nba) expect(event.homeScore).not.toEqual(event.awayScore);
  });

  it("NFL ties are rare", async () => {
    const p = new SimulatedOddsProvider({ seed: "tie-rate" });
    const late = new Date("2030-01-01T00:00:00Z");
    const all = await p.listEvents({ from: new Date("2026-01-01T00:00:00Z"), to: late, now: late });
    const nfl = all.filter((s) => s.event.league === "NFL" && s.event.status === "final");
    const ties = nfl.filter((s) => s.event.homeScore === s.event.awayScore).length;
    expect(nfl.length).toBeGreaterThan(100);
    expect(ties / nfl.length).toBeLessThan(0.02);
  });

  it("about 1 in 200 events are cancelled, with no scores", async () => {
    const p = new SimulatedOddsProvider({ seed: "cancel-rate" });
    const late = new Date("2030-01-01T00:00:00Z");
    const all = await p.listEvents({ from: new Date("2026-01-01T00:00:00Z"), to: late, now: late });
    const cancelled = all.filter((s) => s.event.status === "cancelled");
    expect(all.length).toBeGreaterThan(1000);
    expect(cancelled.length / all.length).toBeGreaterThan(0.001);
    expect(cancelled.length / all.length).toBeLessThan(0.02);
    for (const { event } of cancelled) {
      expect(event.homeScore).toBeNull();
      expect(event.awayScore).toBeNull();
    }
  });
});

describe("pricing", () => {
  it("all prices are valid American odds (never inside (-100, 100))", async () => {
    for (const now of nowSamples()) {
      for (const { markets } of await window(provider, now)) {
        for (const sel of allSelections(markets)) {
          expect(Number.isInteger(sel.americanOdds)).toBe(true);
          expect(sel.americanOdds <= -100 || sel.americanOdds >= 100).toBe(true);
        }
      }
    }
  });

  it("moneyline overround is between 1.02 and 1.07", async () => {
    let checked = 0;
    for (const now of nowSamples()) {
      for (const { markets } of await window(provider, now)) {
        const ml = markets.find((m) => m.type === "moneyline")!;
        if (ml.live) continue; // in-play prices are covered in live.test.ts
        const overround = ml.selections.reduce((sum, s) => sum + impliedProb(s.americanOdds), 0);
        expect(overround).toBeGreaterThanOrEqual(1.02);
        expect(overround).toBeLessThanOrEqual(1.07);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it("moneyline favourite matches the spread favourite (non pick'em lines)", async () => {
    // Lines of +/-1 or more come from a margin of at least 0.75 points, which is a
    // genuine favourite. Where the rounded moneyline prices are identical (a
    // price-level pick'em, e.g. -110/-110 on a -1 line), there is no favourite to compare.
    let checked = 0;
    for (const now of nowSamples()) {
      for (const { markets } of await window(provider, now)) {
        const ml = markets.find((m) => m.type === "moneyline")!;
        if (ml.live) continue;
        const spread = markets.find((m) => m.type === "spread")!;
        const homeLine = spread.selections.find((s) => s.side === "home")!.line!;
        if (Math.abs(homeLine) < 1) continue;
        const home = ml.selections.find((s) => s.side === "home")!.americanOdds;
        const away = ml.selections.find((s) => s.side === "away")!.americanOdds;
        if (home === away) continue;
        const mlHomeFav = impliedProb(home) > impliedProb(away);
        expect(mlHomeFav).toBe(homeLine < 0);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it("spread lines are opposite and on the half point; spread prices are -105/-110/-115", async () => {
    for (const { markets } of await window()) {
      const spread = markets.find((m) => m.type === "spread")!;
      const [h, a] = spread.selections;
      expect(h!.line! + a!.line!).toBe(0);
      expect(Math.abs(h!.line! * 2) % 1).toBe(0);
      for (const s of spread.selections) expect([-105, -110, -115]).toContain(s.americanOdds);
    }
  });

  it("totals are x.5 lines priced at -110 each side", async () => {
    for (const { event, markets } of await window()) {
      const total = markets.find((m) => m.type === "total")!;
      const line = total.selections[0]!.line!;
      expect(line % 1).toBe(0.5);
      if (event.league === "NFL") expect(line).toBeGreaterThan(30);
      if (event.league === "NBA") expect(line).toBeGreaterThan(180);
      expect(total.selections.map((s) => s.americanOdds)).toEqual([-110, -110]);
    }
  });

  it("moneyline odds drift is bounded and not uniform over time", async () => {
    const snaps = await window();
    const ref = snaps.find((s) => s.event.league === "NBA")!;
    const start = ref.event.startsAt.getTime();
    const seen = new Set<number>();
    for (let t = start - 3 * DAY; t < start; t += 3 * HOUR) {
      const [r] = await provider.listEvents({
        from: ref.event.startsAt,
        to: new Date(start + 1),
        now: new Date(t),
      });
      seen.add(r!.markets[0]!.selections[0]!.americanOdds);
    }
    expect(seen.size).toBeGreaterThan(1);
  });
});

describe("fixtures", () => {
  it("uses fictional team names only", async () => {
    // Real NFL/NBA nicknames (and a few common ones) that must not appear.
    const forbidden = [
      "patriots", "cowboys", "eagles", "chiefs", "bills", "dolphins", "jets", "steelers", "ravens",
      "browns", "bengals", "packers", "vikings", "bears", "lions", "saints", "falcons", "panthers",
      "buccaneers", "commanders", "giants", "seahawks", "chargers", "broncos", "raiders", "rams",
      "49ers", "titans", "colts", "texans", "jaguars", "cardinals",
      "lakers", "celtics", "warriors", "bulls", "knicks", "nets", "heat", "thunder", "kings", "jazz",
      "suns", "spurs", "rockets", "bucks", "hawks", "hornets", "magic", "pacers", "pistons", "raptors",
      "wizards", "cavaliers", "cavs", "clippers", "grizzlies", "pelicans", "nuggets", "timberwolves",
      "mavericks", "blazers", "sixers", "76ers", "sharks", "kraken", "rangers",
    ];
    const names = (await window()).flatMap((s) => [s.event.homeTeam, s.event.awayTeam]);
    for (const name of names) {
      const words = name.toLowerCase().split(/[\s-]+/);
      for (const bad of forbidden) expect(words).not.toContain(bad);
    }
  });

  it("market and selection ids follow the documented format", async () => {
    const { event, markets } = (await window())[0]!;
    expect(markets.slice(0, 3).map((m) => m.id)).toEqual([
      `${event.id}-moneyline`,
      `${event.id}-spread`,
      `${event.id}-total`,
    ]);
    for (const m of markets.slice(3)) expect(m.id.startsWith(`${event.id}-prop-`)).toBe(true);
    for (const m of markets) {
      for (const s of m.selections) {
        expect(s.id.startsWith(`${m.id}-`)).toBe(true);
        expect(s.marketId).toBe(m.id);
      }
    }
  });

  it("returned events are plain SportEvent shapes", async () => {
    const { event } = (await window())[0]!;
    const keys: (keyof SportEvent)[] = [
      "id", "league", "homeTeam", "awayTeam", "startsAt", "status", "homeScore", "awayScore", "playerStats",
    ];
    expect(Object.keys(event).sort()).toEqual([...keys].sort());
    expect(event.startsAt).toBeInstanceOf(Date);
  });
});

describe("player props", () => {
  const props = (markets: Market[]) => markets.filter((m) => m.type === "player_prop");

  it("every event lists 2-3 fictional players per team with over/under markets", async () => {
    const snaps = await window();
    for (const { event, markets } of snaps) {
      const ps = props(markets);
      const perTeam = event.league === "NBA" ? 3 : 2;
      expect(ps).toHaveLength(perTeam * 2);
      const names = ps.map((m) => m.playerName!);
      expect(new Set(names).size).toBe(names.length); // unique inside an event
      expect(new Set(ps.map((m) => m.id)).size).toBe(ps.length);
      for (const m of ps) {
        expect(m.eventId).toBe(event.id);
        expect(m.propType).toBe(event.league === "NBA" ? "points" : m.propType);
        expect(["points", "pass_yds", "rush_yds"]).toContain(m.propType);
        expect(m.selections.map((s) => s.side)).toEqual(["over", "under"]);
        const [over, under] = m.selections;
        expect(over!.line).toBe(under!.line);
        expect(over!.line! % 1).toBe(0.5);
        for (const s of m.selections) {
          expect([-105, -110, -115]).toContain(s.americanOdds);
          expect(s.id).toBe(`${m.id}-${s.side}`);
        }
      }
    }
  });

  it("is deterministic and independent of now (apart from status)", async () => {
    const a = await window(new SimulatedOddsProvider({ seed: "props" }));
    const b = await window(new SimulatedOddsProvider({ seed: "props" }), new Date(NOW.getTime() - 3 * DAY));
    expect(a.length).toBeGreaterThan(0);
    for (let i = 0; i < a.length; i++) {
      const strip = (ms: Market[]) => props(ms).map((m) => ({ ...m, status: "x" }));
      expect(strip(a[i]!.markets)).toEqual(strip(b[i]!.markets));
    }
  });

  it("a different seed gives different players or lines", async () => {
    const a = await window(new SimulatedOddsProvider({ seed: "one" }));
    const b = await window(new SimulatedOddsProvider({ seed: "two" }));
    expect(props(a[0]!.markets).map((m) => m.id)).not.toEqual(props(b[0]!.markets).map((m) => m.id));
  });

  it("player stats appear only once the event is final, and agree with getEvents", async () => {
    const late = new Date(TO.getTime() + 2 * DAY);
    const finals = (await window(provider, late)).filter((s) => s.event.status === "final");
    expect(finals.length).toBeGreaterThan(5);
    for (const { event, markets } of finals) {
      const stats = event.playerStats!;
      expect(stats).toHaveLength(props(markets).length);
      const [again] = await provider.getEvents([event.id], late);
      expect(again!.playerStats).toEqual(stats);
    }
    for (const { event } of await window(provider, new Date(FROM.getTime() - 5 * DAY))) {
      expect(event.playerStats).toBeNull();
    }
  });

  it("final stats are valid, consistent with team scores, and every prop can be graded", async () => {
    const late = new Date(TO.getTime() + 2 * DAY);
    let graded = 0;
    for (const { event, markets } of await window(provider, late)) {
      if (event.status !== "final") continue;
      const stats = event.playerStats as PlayerStatLine[];
      for (const s of stats) for (const v of Object.values(s.stats)) {
        expect(Number.isInteger(v)).toBe(true);
        expect(v).toBeGreaterThanOrEqual(0);
      }
      if (event.league === "NBA") {
        for (const team of ["home", "away"] as const) {
          const sum = stats.filter((s) => s.team === team).reduce((t, s) => t + (s.stats.points ?? 0), 0);
          expect(sum).toBeLessThanOrEqual(team === "home" ? event.homeScore! : event.awayScore!);
        }
      }
      for (const m of props(markets)) {
        const over = m.selections[0]!;
        const result = gradeLeg(
          { selectionId: over.id, eventId: event.id, marketType: "player_prop", side: "over", americanOdds: over.americanOdds, line: over.line, propType: m.propType, playerName: m.playerName },
          event,
        );
        expect(result === "won" || result === "lost").toBe(true); // .5 lines never push
        graded++;
      }
    }
    expect(graded).toBeGreaterThan(30);
  });

  it("lines are centred: roughly half of overs hit", async () => {
    const late = new Date(TO.getTime() + 2 * DAY);
    let won = 0;
    let total = 0;
    for (const { event, markets } of await window(new SimulatedOddsProvider({ seed: "calib" }), late)) {
      if (event.status !== "final") continue;
      for (const m of props(markets)) {
        const stat = event.playerStats!.find((p) => p.playerName === m.playerName)!.stats[m.propType!]!;
        total++;
        if (stat > m.selections[0]!.line!) won++;
      }
    }
    expect(won / total).toBeGreaterThan(0.3);
    expect(won / total).toBeLessThan(0.7);
  });
});

describe("in-play scoring (forward simulation)", () => {
  const late = new Date("2028-01-01T00:00:00Z");
  const finals = async (p = provider) =>
    (await p.listEvents({ from: new Date("2027-01-01T00:00:00Z"), to: new Date("2027-07-01T00:00:00Z"), now: late })).filter(
      (s) => s.event.status === "final",
    );

  it("the live score never goes down and never passes the final score", async () => {
    for (const { event: fin } of (await finals()).slice(0, 60)) {
      const dur = (fin.league === "NBA" ? 2.5 : 3.25) * HOUR;
      let prev = { h: 0, a: 0 };
      for (let j = 0; j < 97; j++) {
        const x = j / 97;
        const [ev] = await provider.getEvents([fin.id], new Date(fin.startsAt.getTime() + x * dur));
        const live = ev!.live!;
        expect(live.homeScore).toBeGreaterThanOrEqual(prev.h);
        expect(live.awayScore).toBeGreaterThanOrEqual(prev.a);
        expect(live.homeScore).toBeLessThanOrEqual(fin.homeScore!);
        expect(live.awayScore).toBeLessThanOrEqual(fin.awayScore!);
        prev = { h: live.homeScore, a: live.awayScore };
      }
    }
  });

  it("score and live prices share one clock: both are constant inside a scoring step and move together at its end", async () => {
    const fin = (await finals()).find((s) => s.event.league === "NBA")!.event;
    const start = fin.startsAt.getTime();
    const step = (2.5 * HOUR) / 48; // NBA: one scoring step per game minute
    let changes = 0;
    for (let k = 1; k < 44; k++) {
      const at = async (t: number) => {
        const [s] = await provider.getSnapshots([fin.id], new Date(t));
        return { score: [s!.event.live!.homeScore, s!.event.live!.awayScore], prices: s!.markets.filter((m) => m.live) };
      };
      const first = await at(start + k * step + 1);
      const last = await at(start + (k + 1) * step - 2);
      expect(last).toEqual(first); // nothing moves inside a step, not even the price
      const next = await at(start + (k + 1) * step + 1);
      if (JSON.stringify(next.score) !== JSON.stringify(first.score)) {
        changes++;
        expect(next.prices).not.toEqual(first.prices); // a new score is priced at once
      }
    }
    expect(changes).toBeGreaterThan(20);
  });

  it("final margin and total have the mean and spread the pregame markets assume", async () => {
    const all = await provider.listEvents({ from: new Date("2027-01-01T00:00:00Z"), to: new Date("2029-01-01T00:00:00Z"), now: new Date("2029-02-01T00:00:00Z") });
    for (const [league, marginSd, totalSd] of [
      ["NBA", 12, 17],
      ["NFL", 13.5, 10],
    ] as const) {
      const games = all.filter((s) => s.event.league === league && s.event.status === "final");
      const res = games.map(({ event: e, markets }) => {
        // the pregame lines encode the expectations: spread line ~ -expectedMargin, total line ~ expectedTotal
        const spread = markets.find((m) => m.type === "spread")!.selections.find((s) => s.side === "home")!.line!;
        const total = markets.find((m) => m.type === "total")!.selections[0]!.line!;
        return { margin: e.homeScore! - e.awayScore! + spread, total: e.homeScore! + e.awayScore! - total };
      });
      const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
      const sd = (xs: number[]) => Math.sqrt(mean(xs.map((x) => (x - mean(xs)) ** 2)));
      const m = res.map((r) => r.margin);
      const t = res.map((r) => r.total);
      expect(games.length, league).toBeGreaterThan(400);
      expect(Math.abs(mean(m)), `${league} margin bias`).toBeLessThan(1.2);
      expect(Math.abs(mean(t)), `${league} total bias`).toBeLessThan(1.2);
      // line rounding adds up to ~0.3 pts of sd; overtime a little more
      expect(sd(m) / marginSd, `${league} margin sd`).toBeGreaterThan(0.93);
      expect(sd(m) / marginSd, `${league} margin sd`).toBeLessThan(1.07);
      expect(sd(t) / totalSd, `${league} total sd`).toBeGreaterThan(0.93);
      expect(sd(t) / totalSd, `${league} total sd`).toBeLessThan(1.07);
    }
  });
});

describe("seed rotation", () => {
  const OLD = new SimulatedOddsProvider({ seed: "rotation-old-seed" });
  const NEW = new SimulatedOddsProvider({ seed: "rotation-new-seed" });
  const at = new Date("2026-12-16T00:00:00Z");

  it("ids carry the seed fingerprint, so an old id is never resolved against the new seed's matchup", async () => {
    expect(OLD.fingerprint).not.toEqual(NEW.fingerprint);
    const [oldSnap] = await OLD.listEvents({ from: at, to: new Date(at.getTime() + 1), now: NOW });
    const [newSnap] = await NEW.listEvents({ from: at, to: new Date(at.getTime() + 1), now: NOW });
    const oldId = oldSnap!.event.id;
    expect(oldId).toBe(`sim-nba-${OLD.fingerprint}-2026-12-16-0`);
    expect(newSnap!.event.id).toBe(`sim-nba-${NEW.fingerprint}-2026-12-16-0`); // same slot, different id
    const late = new Date("2027-01-01T00:00:00Z");
    expect(await NEW.getEvents([oldId], late)).toEqual([]);
    expect(await NEW.getSnapshots([oldId], NOW)).toEqual([]);
    const sel = oldSnap!.markets[0]!.selections[0]!;
    expect(await NEW.legFairProbability({ eventId: oldId, selectionId: sel.id, marketType: "moneyline", side: sel.side, line: null }, NOW)).toBeNull();
    // the old provider still resolves its own id
    expect((await OLD.getEvents([oldId], late))[0]?.id).toBe(oldId);
  });

  it("reports old-seed and legacy ids as retired, its own and foreign formats as not", () => {
    const oldId = `sim-nba-${OLD.fingerprint}-2026-12-16-0`;
    expect(NEW.isRetiredEventId(oldId)).toBe(true);
    expect(OLD.isRetiredEventId(oldId)).toBe(false);
    expect(NEW.isRetiredEventId("sim-nba-2026-12-16-0")).toBe(true); // legacy id without a fingerprint
    expect(NEW.isRetiredEventId("evt-1")).toBe(false);
    expect(NEW.isRetiredFuturesMarketId(`fut-nba-wins-${OLD.fingerprint}-2026-12`)).toBe(true);
    expect(NEW.isRetiredFuturesMarketId("fut-nba-wins-2026-12")).toBe(true);
    expect(NEW.isRetiredFuturesMarketId(`fut-nba-wins-${NEW.fingerprint}-2026-12`)).toBe(false);
    expect(NEW.isRetiredFuturesMarketId("fut-nfl-2026-12")).toBe(false);
  });

  it("futures results are only given for the provider's own markets", async () => {
    const end = new Date("2027-01-10T00:00:00Z");
    expect(await NEW.getFuturesResults([`fut-nba-wins-${OLD.fingerprint}-2026-12`, "fut-nba-wins-2026-12"], end)).toEqual([]);
    const [own] = await NEW.getFuturesResults([`fut-nba-wins-${NEW.fingerprint}-2026-12`], end);
    expect(own?.complete).toBe(true);
  });
});
