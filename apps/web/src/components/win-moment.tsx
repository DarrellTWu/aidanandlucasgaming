import { ButtonLink } from "./ui";
import { ShareButton } from "./share-button";

// Static confetti only (no animation loops). Positions are fixed so output is deterministic.
const CONFETTI: { l: string; t: string; w: number; h: number; c: string; r: number; round?: boolean }[] = [
  { l: "6%", t: "14%", w: 14, h: 28, c: "#ffc933", r: 20, round: true },
  { l: "88%", t: "10%", w: 12, h: 12, c: "#ff5c97", r: -30 },
  { l: "18%", t: "70%", w: 10, h: 10, c: "#27d3bf", r: 45 },
  { l: "78%", t: "40%", w: 14, h: 28, c: "#ffc933", r: 10, round: true },
  { l: "48%", t: "6%", w: 10, h: 10, c: "#27d3bf", r: 60 },
  { l: "94%", t: "80%", w: 10, h: 10, c: "#ff5c97", r: 15 },
  { l: "4%", t: "85%", w: 12, h: 24, c: "#ff5c97", r: -20, round: true },
  { l: "32%", t: "20%", w: 10, h: 10, c: "#ffc933", r: 35 },
];

/** Settled-win celebration: static confetti, the net winnings, and only Share + See leaderboard. */
export function WinMoment({ headline, net, sub, sharePath, shareTitle }: { headline: string; net: number; sub: string; sharePath: string; shareTitle: string }) {
  return (
    <section aria-label="Bet won" className="on-purple relative overflow-hidden rounded-card border-3 border-line bg-purple px-6 py-8 text-center text-white shadow-card">
      {/* confetti lives in a band above the actions so it never covers Share / See leaderboard */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-[58%]">
      {CONFETTI.map((c, i) => (
        <span
          key={i}
          aria-hidden="true"
          className="confetti"
          style={{ left: c.l, top: c.t, width: c.w, height: c.h, background: c.c, transform: `rotate(${c.r}deg)`, borderRadius: c.round ? "50%" : 3 }}
        />
      ))}
      </div>
      <span className="relative inline-block -rotate-3 rounded-chip border-3 border-line bg-yellow px-4 py-1.5 font-display text-base font-bold text-ink">{headline}</span>
      <h2 className="relative mt-4 font-display text-6xl font-bold leading-none text-yellow tabular-nums [text-shadow:0_4px_0_#1b1340]">+{net.toLocaleString("en-US")}</h2>
      <p className="relative mt-2 text-base font-bold">{sub}</p>
      <div className="relative mt-6 flex flex-wrap justify-center gap-3">
        <ShareButton path={sharePath} title={shareTitle} label="Share with friends" variant="yellow" />
        <ButtonLink href="/leaderboard" variant="secondary" className="btn-sm">See leaderboard</ButtonLink>
      </div>
    </section>
  );
}
