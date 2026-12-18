// Inline SVG icons (no emoji anywhere): reactions and achievement badges.
import type { AchievementTier, ReactionKind } from "@alg/core";

export const stroke = {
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

export const tierFill: Record<AchievementTier, string> = {
  bronze: "#e29a5b",
  silver: "#d5dbe8",
  gold: "#ffc933",
  platinum: "#8ee9dc",
  diamond: "#a9c8ff",
};

export const glyph: Record<string, React.ReactNode> = {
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
  sgp_hit: <path d="M8 9h8M8 12h8M8 15h5" />,
  teaser_sweep: <path d="M8 14.5l3-5 2 3 3-4M8 16h8" />,
  round_robin_hit: <path d="M15.5 10.5A4 4 0 1 0 16 13M15.5 7.5v3h-3" />,
  live_win: (
    <>
      <circle cx="12" cy="12" r="1.2" />
      <path d="M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7" />
    </>
  ),
  five_leg_club: <path d="M15 8.5H10l-.5 3h3a2 2 0 1 1-.2 3.5" />,
  futures_hit: <path d="M7.5 15.5l3-3 2 2 4-5M13.5 9.5h3v3" />,
  big_score: <path d="M12 7.5v9M14.5 9.5h-3.5a1.5 1.5 0 0 0 0 3h2a1.5 1.5 0 0 1 0 3H9.5" />,
  hot_hand: <path d="M12 16.5c-2 0-3-1.300-3-3 0-2 2-2.500 2-5 2 1 4 3 4 5.500 0 1.500-1 2.500-3 2.500z" />,
  moonshot: <path d="M9 15l6-6M12 9h3v3M8 8.500h.01M16 16h.01" />,
  duel_regular: <path d="M8 8l8 8M16 8l-8 8M8.500 12h7" />,
  duel_master: <path d="M7.500 16.500l9-9M16.500 16.500l-9-9M7.500 10l2-2M14 16.500l2-2" />,
  tournament_win: <path d="M9 8h6v3a3 3 0 0 1-6 0zM12 14v2M10 16.500h4" />,
  bracket_champion: <path d="M8 8.500h3v3h2M8 15.500h3v-4M13 11.500h3" />,
  league_champion: <path d="M8.500 15.500h7M9 15.500l-1-6 2.500 2L12 8.500l1.500 3L16 9.500l-1 6" />,
  survivor_win: <path d="M12 8.500l-3 2v3c0 1.500 1.200 2.500 3 3 1.800-.5 3-1.500 3-3v-3z" />,
  weekly_top10: <path d="M8 15.500l2-6.500 2 3.500 2-3.500 2 6.500zM8.500 17h7" />,
  season_top100: <path d="M9 9l-1.500 6M15 9l-1.500 6M7.500 11h9M7 13.500h9" />,
  season_top10: <path d="M12 7.500l1.200 3 3.200.3-2.400 2.100.8 3.100-2.800-1.700-2.800 1.700.8-3.100-2.400-2.100 3.200-.3z" />,
  season_champion: <path d="M8 15.500l-.5-6 3 2.500L12 8.500l1.500 3.500 3-2.500-.5 6zM8 17.500h8" />,
  founder: <path d="M7.500 15.500v-5L12 8l4.500 2.500v5zM11 15.500v-3h2v3" />,
  hype_squad: <path d="M8 13.500a3.500 3.500 0 0 1 6.500-1.500M16 11l-.5 5M10.500 16h5" />,
  talent_scout: <path d="M9.500 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM6.500 16.500c0-2 1.500-3 3-3s3 1 3 3M16 10v4M14 12h4" />,
  influencer: <path d="M8 12h3l5-3v6l-5-3H8zM11 15l.5 2" />,
  dog_pound: <path d="M8.500 9l1.500 2 2-2 2 2 1.500-2v6h-7z" />,
  full_menu: <path d="M8 9h8M8 12h8M8 15h8M7 9h.01M7 12h.01M7 15h.01" />,
  level_10: <path d="M9 9v6M13 9h3v6h-3z" />,
  level_25: <path d="M8.500 9h3l-3 6h3.500M14.500 9h3M14.500 9v3h2.500a1.500 1.500 0 0 1 0 3h-2.500" />,
  level_50: <path d="M9.500 9H14M9.500 9v3h3a1.500 1.500 0 0 1 0 3H9.500M15 9v6" />,
  streak_7: <path d="M8 10h8M8 14h8M10 8v8M14 8v8" />,
  streak_30: <path d="M12 7.500v4.500l3 2M7.500 12a4.500 4.500 0 1 0 9 0 4.500 4.500 0 0 0-9 0" />,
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
