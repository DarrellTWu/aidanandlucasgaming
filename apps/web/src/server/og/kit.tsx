// Shared building blocks for share-card images (next/og, Arcade League look). Satori supports a CSS subset:
// every container is display:flex and styled inline. Fonts are bundled woff files (OFL) in src/assets/fonts.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";
import { avatarById, type AchievementTier, type PlayerFlair } from "@alg/core";
import { glyph, stroke, tierFill } from "@/components/icons";
import { SHAPES } from "@/components/player-flair";

export const W = 1200;
export const H = 630;
export const C = {
  cream: "#fff3d2",
  ink: "#1b1340",
  muted: "#54487f",
  purple: "#5a2fff",
  yellow: "#ffc933",
  pink: "#ff5c97",
  teal: "#27d3bf",
  lav: "#ece6ff",
  white: "#ffffff",
} as const;

const FRAME_COLOR: Record<string, string> = { plain: C.ink, rookie: C.teal, neon: C.pink, gold: C.yellow, pulse: C.teal, champion: C.yellow, marathon: C.purple };

type FontCfg = { name: string; data: Buffer; weight: 600 | 700 | 800; style: "normal" };
let fontsP: Promise<FontCfg[]> | null = null;
export function loadFonts(): Promise<FontCfg[]> {
  fontsP ??= (async () => {
    const dir = path.join(process.cwd(), "src", "assets", "fonts");
    const f = (file: string, name: string, weight: 600 | 700 | 800): Promise<FontCfg> => readFile(path.join(dir, file)).then((data) => ({ name, data, weight, style: "normal" }));
    return Promise.all([
      f("fredoka-latin-700-normal.woff", "Fredoka", 700),
      f("fredoka-latin-600-normal.woff", "Fredoka", 600),
      f("nunito-latin-800-normal.woff", "Nunito", 800),
      f("nunito-latin-700-normal.woff", "Nunito", 700),
    ]);
  })();
  return fontsP;
}

export async function renderCard(node: React.ReactElement, opts: { cache: "public" | "private" } = { cache: "private" }): Promise<Response> {
  const fonts = await loadFonts();
  const res = new ImageResponse(node, { width: W, height: H, fonts });
  // Settled / public cards can be cached briefly by CDNs and crawlers; anything owner-only never is.
  res.headers.set("Cache-Control", opts.cache === "public" ? "public, max-age=300, s-maxage=300, stale-while-revalidate=600" : "private, no-store");
  return res;
}

export const display = { fontFamily: "Fredoka", fontWeight: 700 } as const;
export const body = { fontFamily: "Nunito", fontWeight: 800 } as const;

/** Cream ground with a faint dot grid, a brand bar on top and the play-money line. */
export function Frame({ children, tone = "cream", label }: { children: React.ReactNode; tone?: "cream" | "purple"; label?: string }) {
  const purple = tone === "purple";
  return (
    <div
      style={{
        width: W,
        height: H,
        display: "flex",
        flexDirection: "column",
        padding: "30px 40px 28px",
        backgroundColor: purple ? C.purple : C.cream,
        backgroundImage: purple ? "radial-gradient(rgba(255,255,255,0.14) 2px, transparent 2px)" : "radial-gradient(rgba(27,19,64,0.10) 2px, transparent 2px)",
        backgroundSize: "26px 26px",
        color: C.ink,
        ...body,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", height: 52 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", width: 48, height: 48, background: C.yellow, border: `4px solid ${C.ink}`, borderRadius: 14, boxShadow: `0 4px 0 ${C.ink}`, ...display, fontSize: 17, letterSpacing: -0.5, color: C.ink }}>A&L</div>
          <div style={{ display: "flex", ...display, fontSize: 28, color: purple ? C.white : C.ink }}>Aidan &amp; Lucas Gaming</div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          {label && <Pill bg={C.yellow} size={20}>{label}</Pill>}
          <Pill bg={C.white} size={20}>PLAY MONEY ONLY</Pill>
        </div>
      </div>
      <div style={{ display: "flex", flex: 1, marginTop: 20 }}>{children}</div>
    </div>
  );
}

export function Pill({ children, bg = C.white, color = C.ink, size = 22, border = 3 }: { children: React.ReactNode; bg?: string; color?: string; size?: number; border?: number }) {
  return (
    <div style={{ display: "flex", alignItems: "center", background: bg, color, border: `${border}px solid ${C.ink}`, borderRadius: 999, padding: `${Math.round(size * 0.18)}px ${Math.round(size * 0.6)}px`, fontFamily: "Fredoka", fontWeight: 700, fontSize: size, lineHeight: 1.1, letterSpacing: 0.5 }}>
      {children}
    </div>
  );
}

export function LevelPill({ level, size = 24 }: { level: number; size?: number }) {
  return <Pill bg={C.yellow} size={size}>{`Lv ${level}`}</Pill>;
}

/** Rounded-square avatar glyph on its colour tile, with the equipped frame as an outer ring. */
export function Avatar({ avatar, frame = "plain", size = 80, name }: { avatar?: string | null; frame?: string; size?: number; name?: string }) {
  const def = avatarById(avatar ?? null);
  const ring = FRAME_COLOR[frame] ?? C.ink;
  const initials = (name ?? "?").replace(/[^A-Za-z0-9]/g, "").slice(0, 2).toUpperCase() || "?";
  const thick = Math.max(3, Math.round(size / 16));
  return (
    <div style={{ display: "flex", width: size, height: size, borderRadius: size * 0.3, border: `${thick}px solid ${C.ink}`, background: ring, padding: thick, boxSizing: "border-box" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", flex: 1, borderRadius: size * 0.22, background: avatar ? def.bg : C.lav, border: `${Math.max(2, thick - 1)}px solid ${C.ink}` }}>
        {avatar ? (
          <svg viewBox="0 0 24 24" width={size * 0.56} height={size * 0.56} fill={C.ink}>
            {SHAPES[def.shape]}
          </svg>
        ) : (
          <div style={{ display: "flex", ...display, fontSize: size * 0.34 }}>{initials}</div>
        )}
      </div>
    </div>
  );
}

/** A player line: avatar, name, level, main sport. */
export function PlayerLine({ name, flair, size = 72, nameSize = 44, light = false }: { name: string; flair: PlayerFlair | null; size?: number; nameSize?: number; light?: boolean }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
      <Avatar avatar={flair?.avatar} frame={flair?.frame} size={size} name={name} />
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <div style={{ display: "flex", ...display, fontSize: nameSize, lineHeight: 1, color: light ? C.white : C.ink }}>{name}</div>
        {flair && (
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <LevelPill level={flair.level} size={20} />
            {flair.main && <Pill bg={C.teal} size={20}>{`Main: ${flair.main}`}</Pill>}
            {flair.title && <div style={{ display: "flex", fontSize: 20, color: light ? C.lav : C.muted }}>{flair.title}</div>}
          </div>
        )}
      </div>
    </div>
  );
}

/** Achievement medal (the same glyphs as the app), at any size. */
export function Medal({ id, tier, size = 120 }: { id: string; tier: AchievementTier; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} style={{ color: C.ink }} {...stroke} stroke={C.ink}>
      <circle cx="12" cy="12" r="10" fill={tierFill[tier]} strokeWidth={1.8} />
      {glyph[id] ?? <path d="M9 12h6" />}
    </svg>
  );
}

/** Thick-outlined white panel with a hard offset shadow. */
export function Panel({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return <div style={{ display: "flex", background: C.white, border: `5px solid ${C.ink}`, borderRadius: 26, boxShadow: `0 8px 0 ${C.ink}`, ...style }}>{children}</div>;
}

/** Rotated rubber-stamp text. */
export function StampMark({ text, bg, color = C.ink, size = 84, rotate = -7 }: { text: string; bg: string; color?: string; size?: number; rotate?: number }) {
  return (
    <div style={{ display: "flex", background: bg, color, border: `6px solid ${C.ink}`, borderRadius: 18, padding: `${size * 0.04}px ${size * 0.3}px`, transform: `rotate(${rotate}deg)`, boxShadow: `0 6px 0 ${C.ink}`, fontFamily: "Fredoka", fontWeight: 700, fontSize: size, letterSpacing: 2, lineHeight: 1.15 }}>
      {text}
    </div>
  );
}

/** Generic card for anything private or unknown: no data, just the brand. */
export function BrandCard({ headline, sub }: { headline: string; sub: string }) {
  return (
    <Frame>
      <div style={{ display: "flex", flex: 1, alignItems: "center", justifyContent: "center" }}>
        <Panel style={{ flexDirection: "column", alignItems: "center", padding: "50px 70px", gap: 14 }}>
          <div style={{ display: "flex", ...display, fontSize: 72, lineHeight: 1.05, textAlign: "center" }}>{headline}</div>
          <div style={{ display: "flex", fontSize: 30, color: C.muted, textAlign: "center" }}>{sub}</div>
        </Panel>
      </div>
    </Frame>
  );
}
