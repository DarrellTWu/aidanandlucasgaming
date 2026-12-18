// Inline SVG icons (no emoji anywhere): reactions and achievement badges.
import type { AchievementTier, ReactionKind } from "@alg/core";

const stroke = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

export function ReactionIcon({ kind, className = "h-4 w-4" }: { kind: ReactionKind; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false" {...stroke}>
      {kind === "fire" && <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.4-.5-2-1-3-1-2.1-.2-4 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.2.4-2.3 1-3a2.5 2.5 0 0 0 2.5 2.5z" />}
      {kind === "clap" && (
        <>
          <path d="M8 20l-4-4a2 2 0 0 1 0-2.8l4.5-4.5a2 2 0 0 1 2.8 0l6.2 6.2a4 4 0 0 1 0 5.6l-.5.5a4 4 0 0 1-5.6 0L8 20z" />
          <path d="M9 4.5V3M5.5 6 4.5 5M13 5.5l1-1" />
        </>
      )}
      {kind === "laugh" && (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M7.5 13.5a4.5 4.5 0 0 0 9 0z" />
          <path d="M8.5 9.5h.01M15.5 9.5h.01" strokeWidth={2.6} />
        </>
      )}
      {kind === "ice" && <path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M9.5 4.5 12 7l2.5-2.5M9.5 19.5 12 17l2.5 2.5" />}
    </svg>
  );
}

const tierFill: Record<AchievementTier, string> = {
  bronze: "#e29a5b",
  silver: "#d5dbe8",
  gold: "#ffc933",
};

const glyph: Record<string, React.ReactNode> = {
  first_win: <path d="M8.5 12.5l2.5 2.5 4.5-5" />,
  three_leg_club: <path d="M8.5 9.5h5l-3 2.5h2.5a1.8 1.8 0 1 1-1.8 2.3" />,
  long_shot: <path d="M9 15l6-6M10 9h5v5" />,
  calibrated: (
    <>
      <circle cx="12" cy="12" r="3.5" />
      <circle cx="12" cy="12" r=".6" />
    </>
  ),
  duelist: <path d="M9 9l6 6M15 9l-6 6" />,
  giant_slayer: <path d="M8 15.5l4-7 4 7z" />,
  podium: <path d="M8.5 15.5v-2M12 15.5v-5M15.5 15.5v-3" strokeWidth={2.6} />,
  two_sport: (
    <>
      <circle cx="10" cy="12" r="2.5" />
      <circle cx="14.5" cy="12" r="2.5" />
    </>
  ),
  contrarian: <path d="M8.5 10h7l-2-2M15.5 14h-7l2 2" />,
  tastemaker: <path d="M12 8.5l1.2 2.5 2.8.4-2 2 .5 2.8-2.5-1.3-2.5 1.3.5-2.8-2-2 2.8-.4z" />,
  prop_star: <path d="M12 8l1 3h3l-2.5 2 1 3L12 14l-2.5 2 1-3L8 11h3z" />,
  recruiter: <path d="M9 12h6M12 9v6" />,
  rookie: <path d="M8 15.5V9l4 2.5L16 9v6.5" />,
};

/** A round medal with a per-badge glyph; tier sets the fill. Locked badges are dashed lavender. */
export function AchievementIcon({ id, tier, earned = true, className = "h-9 w-9" }: { id: string; tier: AchievementTier; earned?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`${className} ${earned ? "text-ink" : "text-muted"}`} aria-hidden="true" focusable="false" {...stroke}>
      <circle
        cx="12"
        cy="12"
        r="10"
        fill={earned ? tierFill[tier] : "#ece6ff"}
        strokeWidth={earned ? 1.8 : 1.6}
        strokeDasharray={earned ? undefined : "3 2.4"}
      />
      {glyph[id] ?? <path d="M9 12h6" />}
    </svg>
  );
}
