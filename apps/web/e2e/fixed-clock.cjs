// Test-only clock shift for the e2e server and seed, loaded with `node --require` via NODE_OPTIONS (serve.mjs).
//
// The app reads the real clock (`new Date()` in ~70 places), and the simulated league plays NBA games from about
// 7 PM New York time. During those hours the Board shows live games first, tonight's pick'em round is locked and
// tonight's featured tournament has no games left to bet on, so several specs failed depending on when CI ran
// (audit W-18). This shifts the Node clock so "now" is 12:00 New York time on the current New York date, and then
// runs forward normally. No game is live at noon, so the board is the same whenever the suite runs.
//
// Opt out with E2E_REAL_CLOCK=1. Override the hour with E2E_CLOCK_NY_HOUR (0-23).
"use strict";

if (process.env.E2E_REAL_CLOCK !== "1") {
  const RealDate = Date;
  const hour = Number.parseInt(process.env.E2E_CLOCK_NY_HOUR ?? "12", 10);

  /** UTC epoch ms of `hour`:00 New York time on the New York calendar date of `ms`. */
  const nyHourOn = (ms) => {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })
        .formatToParts(new RealDate(ms))
        .map((p) => [p.type, p.value]),
    );
    // New York's UTC offset at `ms`, from the difference between its wall clock and UTC.
    const wallAsUtc = RealDate.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
    const offset = wallAsUtc - (ms - (ms % 1000));
    return RealDate.UTC(+parts.year, +parts.month - 1, +parts.day, hour, 0, 0) - offset;
  };

  // Fixed for the whole run (E2E_CLOCK_SHIFT_MS) so the seed and the server agree.
  const start = RealDate.now();
  const fixed = process.env.E2E_CLOCK_SHIFT_MS;
  const shift = fixed !== undefined && fixed !== "" ? Number(fixed) : nyHourOn(start) - start;
  process.env.E2E_CLOCK_SHIFT_MS = String(shift);

  // Patch in place rather than replacing the class: statics (UTC, parse) and instanceof keep working.
  const realNow = RealDate.now.bind(RealDate);
  RealDate.now = () => realNow() + shift;
  globalThis.Date = new Proxy(RealDate, {
    construct(target, args, newTarget) {
      return Reflect.construct(target, args.length === 0 ? [realNow() + shift] : args, newTarget);
    },
  });
}
