// How a player is shown everywhere: avatar + frame, level chip, title and fandom badges (ADR 0011).
// Server-safe (no hooks). Pass `flair` from getFlair(); without it the row falls back to a plain initials avatar.
import Link from "next/link";
import { AchievementIcon } from "./icons";
import { achievementById, avatarById, teamCode, teamColor, teamIdFor, type AvatarShape, type League, type PlayerFlair } from "@alg/core";

const INK = "#1b1340";

/** 24x24 glyphs, drawn in ink on the avatar's colour. */
export const SHAPES: Record<AvatarShape, React.ReactNode> = {
  star: <path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" />,
  bolt: <path d="M13.5 2L5 13.5h5.5L9.5 22 19 9.5h-5.8z" />,
  heart: <path d="M12 20.5C4.5 15 3 11.5 3 9a4.5 4.5 0 0 1 9-1.2A4.5 4.5 0 0 1 21 9c0 2.500-1.500 6-9 11.500z" />,
  diamond: <path d="M12 2.500l8 9.500-8 9.500-8-9.500z" />,
  crown: <path d="M3 8l4.500 4L12 5l4.500 7L21 8l-2 11H5z" />,
  ball: (
    <>
      <circle cx="12" cy="12" r="9" fill="none" stroke={INK} strokeWidth="2.200" />
      <path d="M3 12h18M12 3v18M6 5.500c3 3.500 3 9.500 0 13M18 5.500c-3 3.500-3 9.500 0 13" fill="none" stroke={INK} strokeWidth="1.500" />
    </>
  ),
  football: (
    <>
      <ellipse cx="12" cy="12" rx="9.500" ry="6" transform="rotate(-35 12 12)" />
      <path d="M8.500 15.500l7-7M10 9.500l1 1M12 11.500l1 1M14 13.500l1 1" stroke="#fff" strokeWidth="1.600" fill="none" strokeLinecap="round" />
    </>
  ),
  flame: <path d="M12 2.500c.5 3.500 5.500 6 5.500 11a5.500 5.500 0 0 1-11 0c0-2 1-3.500 2-4.500.2 1.500 1 2.500 2 2.500-.5-3 .5-6 1.500-9z" />,
  rocket: (
    <>
      <path d="M12 2c4 2 5.500 6.500 5 11l-2.500 2.500h-5L7 13c-.5-4.500 1-9 5-11z" />
      <circle cx="12" cy="9" r="1.800" fill="#fff" />
      <path d="M7.500 14L4.500 18l4-.5zM16.500 14l3 4-4-.5zM10.500 17.500L12 22l1.500-4.500z" />
    </>
  ),
  ghost: (
    <>
      <path d="M5 21V11a7 7 0 0 1 14 0v10l-2.300-2-2.350 2-2.350-2-2.350 2-2.300-2z" />
      <circle cx="9.500" cy="11" r="1.500" fill="#fff" />
      <circle cx="14.500" cy="11" r="1.500" fill="#fff" />
    </>
  ),
  skull: (
    <>
      <path d="M12 3a8 8 0 0 0-8 8c0 2.500 1 4 2.500 5V20h11v-4c1.500-1 2.500-2.500 2.500-5a8 8 0 0 0-8-8z" />
      <rect x="6.500" y="9" width="3.500" height="3.500" fill="#fff" />
      <rect x="14" y="9" width="3.500" height="3.500" fill="#fff" />
    </>
  ),
  shield: <path d="M12 2.500l8 3v6c0 5-3.500 8.500-8 10-4.500-1.500-8-5-8-10v-6z" />,
  target: (
    <>
      <circle cx="12" cy="12" r="9" fill="none" stroke={INK} strokeWidth="2.200" />
      <circle cx="12" cy="12" r="5" fill="none" stroke={INK} strokeWidth="2.200" />
      <circle cx="12" cy="12" r="1.800" />
    </>
  ),
  pad: (
    <>
      <path d="M7 7h10a5 5 0 0 1 5 5v2a3 3 0 0 1-5.500 1.500L15 14H9l-1.500 1.500A3 3 0 0 1 2 14v-2a5 5 0 0 1 5-5z" />
      <path d="M7.500 10v3M6 11.500h3M16.500 10.500h.01M18 12.500h.01" stroke="#fff" strokeWidth="1.800" strokeLinecap="round" />
    </>
  ),
  trophy: (
    <>
      <path d="M7 3h10v6a5 5 0 0 1-10 0zM7 5H3.500c0 3 1.500 4.500 3.500 5M17 5h3.500c0 3-1.500 4.500-3.500 5M10.500 14h3v3h-3zM8 21h8v-2.500H8z" />
    </>
  ),
  moon: <path d="M20 14.500A8.500 8.500 0 0 1 9.500 4 8.500 8.500 0 1 0 20 14.500z" />,
};

/** Rounded-square avatar with the equipped frame. `frame` ids: see FRAMES in core; styles are `.frame-*` in globals.css. */
export function PlayerAvatar({ avatar, frame = "plain", size = 32, name }: { avatar?: string | null; frame?: string; size?: number; name?: string }) {
  const def = avatarById(avatar ?? null);
  const initials = (name ?? "?").replace(/[^A-Za-z0-9]/g, "").slice(0, 2).toUpperCase() || "?";
  return (
    <span
      aria-hidden="true"
      data-avatar={avatar ?? "initials"}
      className={`avatar frame-${frame}`}
      style={{ width: size, height: size, background: avatar ? def.bg : undefined }}
    >
      {avatar ? (
        <svg viewBox="0 0 24 24" width={size * 0.66} height={size * 0.66} fill={INK}>
          {SHAPES[def.shape]}
        </svg>
      ) : (
        <span className="font-display text-[11px] font-bold" style={{ fontSize: Math.max(10, size * 0.38) }}>{initials}</span>
      )}
    </span>
  );
}

export function LevelChip({ level, className = "" }: { level: number; className?: string }) {
  return (
    <span data-testid="level-chip" className={`lvl-chip ${className}`} title={`Level ${level}`}>
      <span aria-hidden="true">Lv</span> {level}
      <span className="sr-only">Level {level}</span>
    </span>
  );
}

/** Small diamond medal for a pinned diamond achievement (leaderboard rows, profile header). */
export function DiamondPin({ id, name }: { id: string; name?: string }) {
  return (
    <span data-testid="diamond-pin" title={name ? `Diamond: ${name}` : "Diamond achievement"} className="inline-flex shrink-0 items-center">
      <AchievementIcon id={id} tier="diamond" className="h-5 w-5" />
      <span className="sr-only">Pinned diamond achievement{name ? `: ${name}` : ""}</span>
    </span>
  );
}

/** Team badge: a coloured tag with a three-letter code. */
export function FandomBadge({ name, teamId }: { name: string; teamId?: string }) {
  const id = teamId ?? teamIdFor(name);
  return (
    <span className="fandom-badge" title={`${name} fan`} style={{ background: teamColor(id) }}>
      <span aria-hidden="true">{teamCode(name)}</span>
      <span className="sr-only">{name} fan</span>
    </span>
  );
}

/**
 * Avatar + name (linked to the profile) + level + fandom badges.
 * `compact` drops the level chip and title (tight rows); `children` renders after the name (e.g. a "You" chip).
 */
export function PlayerName({
  name,
  flair,
  href,
  size = 28,
  compact = false,
  showTitle = false,
  className = "",
  nameClassName = "font-bold hover:text-accent hover:underline",
  children,
}: {
  name: string;
  flair?: PlayerFlair | null;
  href?: string | null;
  size?: number;
  compact?: boolean;
  showTitle?: boolean;
  className?: string;
  nameClassName?: string;
  children?: React.ReactNode;
}) {
  const to = href === undefined ? `/u/${encodeURIComponent(name)}` : href;
  return (
    <span className={`inline-flex min-w-0 items-center gap-2 ${className}`}>
      <PlayerAvatar avatar={flair?.avatar ?? null} frame={flair?.frame} size={size} name={name} />
      {to ? <Link href={to} className={`truncate ${nameClassName}`}>{name}</Link> : <span className={`truncate ${nameClassName}`}>{name}</span>}
      {flair && !compact && <LevelChip level={flair.level} />}
      {flair?.fandom.map((f) => <FandomBadge key={f.league} name={f.name} teamId={f.teamId} />)}
      {flair?.diamond && <DiamondPin id={flair.diamond} name={achievementById(flair.diamond)?.name} />}
      {flair && showTitle && flair.title && <span className="hidden text-xs font-extrabold text-muted sm:inline">{flair.title}</span>}
      {children}
    </span>
  );
}

/** "Your main: NBA" (own pages) or "Main: NBA" (others'). The sport a player plays most. */
export function MainChip({ league, own = false, className = "" }: { league: League; own?: boolean; className?: string }) {
  return (
    <span data-testid="main-chip" className={`chip !bg-yellow !text-ink ${className}`} title={own ? "Your main sport: double XP on bets in it" : `Main sport: ${league}`}>
      {own ? "Your main" : "Main"}: {league}
    </span>
  );
}
