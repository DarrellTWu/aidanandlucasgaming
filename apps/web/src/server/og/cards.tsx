// Layouts of the share-card images (1200x630). Data is shaped by lib/share-cards.ts; these only lay it out.
import type { PlayerFlair } from "@alg/core";
import type { BetCardData, RecapCardData } from "@/lib/share-cards";
import { STAMP_TONE } from "@/lib/share-cards";
import { Avatar, C, Frame, LevelPill, Medal, Panel, PlayerLine, Pill, StampMark, display } from "./kit";
import type { AchievementTier } from "@alg/core";

const RESULT_BAR: Record<string, string> = { won: C.teal, lost: C.pink, push: C.yellow, void: C.lav, open: C.lav };

// --- Bet ---------------------------------------------------------------------------------------

export function BetImage({ name, flair, bet }: { name: string; flair: PlayerFlair | null; bet: BetCardData }) {
  // Few legs get bigger rows so the card never looks empty.
  const big = bet.legs.length <= 2;
  const tone = STAMP_TONE[bet.stamp];
  const stampBg = tone === "win" ? C.teal : tone === "loss" ? C.pink : C.yellow;
  return (
    <Frame label={bet.title.toUpperCase()}>
      <div style={{ display: "flex", flex: 1, gap: 28 }}>
        <div style={{ display: "flex", flexDirection: "column", flex: 1, gap: 16, minWidth: 0, justifyContent: big ? "center" : "flex-start" }}>
          <PlayerLine name={name} flair={flair} />
          <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 4 }}>
            {bet.legs.map((l, i) => (
              <div key={i} style={{ display: "flex", alignItems: "center", background: C.white, border: `4px solid ${C.ink}`, borderRadius: 18, boxShadow: `0 5px 0 ${C.ink}`, overflow: "hidden" }}>
                <div style={{ display: "flex", width: 18, alignSelf: "stretch", background: RESULT_BAR[l.result] ?? C.lav, borderRight: `4px solid ${C.ink}` }} />
                <div style={{ display: "flex", flexDirection: "column", flex: 1, padding: big ? "18px 20px" : "9px 16px", minWidth: 0 }}>
                  <div style={{ display: "flex", ...display, fontSize: big ? 42 : 30, lineHeight: 1.1 }}>{l.pick}</div>
                  <div style={{ display: "flex", fontSize: big ? 24 : 19, color: C.muted }}>{l.event}</div>
                </div>
                <div style={{ display: "flex", marginRight: 14 }}>
                  <Pill bg={C.yellow} size={big ? 34 : 26}>{l.odds}</Pill>
                </div>
              </div>
            ))}
            {bet.moreLegs > 0 && <div style={{ display: "flex", ...display, fontSize: 26, color: C.muted, paddingLeft: 8 }}>{`+ ${bet.moreLegs} more ${bet.moreLegs === 1 ? "leg" : "legs"}`}</div>}
          </div>
        </div>
        <Panel style={{ width: 380, flexDirection: "column", alignItems: "center", justifyContent: "center", background: C.purple, padding: "20px 24px", gap: 12 }}>
          <StampMark text={bet.stamp} bg={stampBg} size={bet.stamp.length > 4 ? 56 : 84} />
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", marginTop: 22 }}>
            <div style={{ display: "flex", fontSize: 22, color: C.lav, letterSpacing: 2 }}>STAKE</div>
            <div style={{ display: "flex", ...display, fontSize: 46, color: C.white, lineHeight: 1 }}>{`${bet.stake} coins`}</div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
            <div style={{ display: "flex", fontSize: 22, color: C.lav, letterSpacing: 2 }}>{bet.payoutLabel}</div>
            <div style={{ display: "flex", ...display, fontSize: 70, color: C.yellow, lineHeight: 1, textShadow: `0 4px 0 ${C.ink}` }}>{bet.payout}</div>
          </div>
          {bet.net && <Pill bg={C.teal} size={26}>{`${bet.net} profit`}</Pill>}
          {!bet.net && bet.combinedOdds && bet.stamp !== "LOST" && <Pill bg={C.yellow} size={24}>{`${bet.combinedOdds} combined`}</Pill>}
        </Panel>
      </div>
    </Frame>
  );
}

// --- Profile -----------------------------------------------------------------------------------

export interface ProfileImageData {
  name: string;
  flair: PlayerFlair | null;
  seasonLabel: string;
  rank: string;
  profit: string | null;
  record: string;
  fandom: string[];
  showcase: { id: string; name: string; tier: AchievementTier }[];
}

function Stat({ label, value, bg = C.white }: { label: string; value: string; bg?: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, background: bg, border: `4px solid ${C.ink}`, borderRadius: 20, boxShadow: `0 5px 0 ${C.ink}`, padding: "10px 18px" }}>
      <div style={{ display: "flex", fontSize: 18, color: C.muted, letterSpacing: 1.5 }}>{label.toUpperCase()}</div>
      <div style={{ display: "flex", ...display, fontSize: 46, lineHeight: 1.1 }}>{value}</div>
    </div>
  );
}

export function ProfileImage({ p }: { p: ProfileImageData }) {
  return (
    <Frame label="PLAYER CARD">
      <div style={{ display: "flex", flex: 1, gap: 28 }}>
        <div style={{ display: "flex", flexDirection: "column", flex: 1, gap: 20, justifyContent: "center", minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
            <Avatar avatar={p.flair?.avatar} frame={p.flair?.frame} size={168} name={p.name} />
            <div style={{ display: "flex", flexDirection: "column", gap: 10, minWidth: 0 }}>
              <div style={{ display: "flex", ...display, fontSize: p.name.length > 12 ? 60 : 78, lineHeight: 1 }}>{p.name}</div>
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                {p.flair && <LevelPill level={p.flair.level} size={28} />}
                {p.flair?.main && <Pill bg={C.teal} size={28}>{`Main: ${p.flair.main}`}</Pill>}
                {p.fandom.slice(0, 1).map((f) => <Pill key={f} bg={C.white} size={26}>{f}</Pill>)}
              </div>
              {p.flair?.title && <div style={{ display: "flex", fontSize: 28, color: C.muted }}>{p.flair.title}</div>}
            </div>
          </div>
          <div style={{ display: "flex", gap: 16 }}>
            <Stat label="Season rank" value={p.rank} bg={C.yellow} />
            {p.profit !== null && <Stat label="Season profit" value={p.profit} />}
            <Stat label="Record W-L-P" value={p.record} />
          </div>
        </div>
        <Panel style={{ width: 330, flexDirection: "column", background: C.purple, padding: "20px 22px", gap: 14 }}>
          <div style={{ display: "flex", ...display, fontSize: 30, color: C.yellow, letterSpacing: 1 }}>SHOWCASE</div>
          {p.showcase.length === 0 && <div style={{ display: "flex", fontSize: 24, color: C.lav }}>Badges to be pinned</div>}
          {p.showcase.slice(0, 3).map((a) => (
            <div key={a.id} style={{ display: "flex", alignItems: "center", gap: 14, background: C.white, border: `4px solid ${C.ink}`, borderRadius: 18, padding: "8px 12px" }}>
              <Medal id={a.id} tier={a.tier} size={64} />
              <div style={{ display: "flex", flex: 1, ...display, fontSize: 26, lineHeight: 1.1 }}>{a.name}</div>
            </div>
          ))}
        </Panel>
      </div>
    </Frame>
  );
}

// --- Achievement ------------------------------------------------------------------------------

const TIER_BG: Record<AchievementTier, string> = { bronze: "#f6c9a0", silver: "#e8ecf5", gold: "#ffe08a", platinum: "#b8f3ea", diamond: "#cfe0ff" };

export interface AchievementImageData {
  name: string;
  id: string;
  tier: AchievementTier;
  description: string;
  xp: number;
  rarityLine: string;
  playerName: string;
  flair: PlayerFlair | null;
  earnedOn: string;
}

export function AchievementImage({ a }: { a: AchievementImageData }) {
  return (
    <Frame label="ACHIEVEMENT UNLOCKED">
      <div style={{ display: "flex", flex: 1, gap: 28, alignItems: "stretch" }}>
        <Panel style={{ width: 430, alignItems: "center", justifyContent: "center", background: TIER_BG[a.tier], backgroundImage: "radial-gradient(rgba(27,19,64,0.12) 3px, transparent 3px)", backgroundSize: "24px 24px" }}>
          <Medal id={a.id} tier={a.tier} size={320} />
        </Panel>
        <div style={{ display: "flex", flexDirection: "column", flex: 1, justifyContent: "center", gap: 16, minWidth: 0 }}>
          <div style={{ display: "flex", gap: 10 }}>
            <Pill bg={C.yellow} size={26}>{a.tier.toUpperCase()}</Pill>
            <Pill bg={C.white} size={26}>{`+${a.xp} XP`}</Pill>
          </div>
          <div style={{ display: "flex", ...display, fontSize: a.name.length > 14 ? 76 : 96, lineHeight: 1 }}>{a.name}</div>
          <div style={{ display: "flex", fontSize: 30, color: C.muted, lineHeight: 1.2 }}>{a.description}</div>
          <div style={{ display: "flex" }}>
            <Pill bg={C.pink} size={34} color={C.ink} border={4}>{a.rarityLine}</Pill>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 14, marginTop: 6 }}>
            <PlayerLine name={a.playerName} flair={a.flair} size={64} nameSize={34} />
            <div style={{ display: "flex", fontSize: 22, color: C.muted, marginLeft: "auto" }}>{a.earnedOn}</div>
          </div>
        </div>
      </div>
    </Frame>
  );
}

// --- Season recap (Wrapped) -----------------------------------------------------------------

export function RecapImage({ name, flair, seasonLabel, live, r }: { name: string; flair: PlayerFlair | null; seasonLabel: string; live: boolean; r: RecapCardData }) {
  const tiles: { label: string; value: string; sub?: string; bg: string; size?: number }[] = [
    { label: live ? "Season rank" : "Final rank", value: r.rank, sub: r.rankSub, bg: C.yellow },
    { label: "Best hit", value: r.bestHit, sub: r.bestHitSub, bg: C.white },
    { label: "Biggest parlay", value: r.biggestParlay, sub: r.biggestParlaySub, bg: C.white },
    { label: "Favourite team", value: r.favouriteTeam, bg: C.teal, size: 38 },
  ];
  return (
    <Frame tone="purple" label={live ? "SO FAR" : undefined}>
      <div style={{ display: "flex", flex: 1, gap: 28 }}>
        <div style={{ display: "flex", flexDirection: "column", width: 470, justifyContent: "center", gap: 10 }}>
          <div style={{ display: "flex", ...display, fontSize: 40, color: C.yellow, letterSpacing: 2 }}>{`${seasonLabel.toUpperCase()} WRAPPED`}</div>
          <div style={{ display: "flex", ...display, fontSize: 28, color: C.lav }}>SEASON PROFIT</div>
          <div style={{ display: "flex", ...display, fontSize: r.profit.length > 6 ? 118 : 148, lineHeight: 1, color: r.profitPositive ? C.yellow : C.white, textShadow: `0 8px 0 ${C.ink}` }}>{r.profit}</div>
          <div style={{ display: "flex", fontSize: 28, color: C.lav }}>{`coins \u00b7 record ${r.record}`}</div>
          <div style={{ display: "flex", marginTop: 14 }}>
            <PlayerLine name={name} flair={flair} size={64} nameSize={36} light />
          </div>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", flex: 1, gap: 18, alignContent: "center" }}>
          {tiles.map((t) => (
            <div key={t.label} style={{ display: "flex", flexDirection: "column", justifyContent: "center", width: 296, height: 190, background: t.bg, border: `5px solid ${C.ink}`, borderRadius: 26, boxShadow: `0 8px 0 ${C.ink}`, padding: "10px 20px", gap: 6 }}>
              <div style={{ display: "flex", fontSize: 20, color: C.muted, letterSpacing: 1.5 }}>{t.label.toUpperCase()}</div>
              <div style={{ display: "flex", ...display, fontSize: t.size ?? 64, lineHeight: 1.05 }}>{t.value}</div>
              {t.sub && <div style={{ display: "flex", fontSize: 24, color: C.muted }}>{t.sub}</div>}
            </div>
          ))}
        </div>
      </div>
    </Frame>
  );
}

// --- Leaderboard top 3 ------------------------------------------------------------------------

export interface PodiumEntry { name: string; flair: PlayerFlair | null; value: string; rank: number }

export function LeaderboardImage({ title, periodLabel, prize, top }: { title: string; periodLabel: string; prize: string; top: PodiumEntry[] }) {
  // Podium order: 2nd, 1st, 3rd.
  const order = [top.find((t) => t.rank === 2) ?? top[1], top.find((t) => t.rank === 1) ?? top[0], top.find((t) => t.rank === 3) ?? top[2]].filter((x): x is PodiumEntry => !!x);
  const height: Record<number, number> = { 1: 190, 2: 140, 3: 110 };
  const color: Record<number, string> = { 1: C.yellow, 2: "#d5dbe8", 3: "#e29a5b" };
  return (
    <Frame label={periodLabel.toUpperCase()}>
      <div style={{ display: "flex", flexDirection: "column", flex: 1, gap: 10 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ display: "flex", ...display, fontSize: 60, lineHeight: 1 }}>{title}</div>
          <Pill bg={C.purple} color={C.white} size={22}>{prize}</Pill>
        </div>
        <div style={{ display: "flex", flex: 1, alignItems: "flex-end", justifyContent: "center", gap: 20 }}>
          {order.length === 0 && <div style={{ display: "flex", ...display, fontSize: 40, color: C.muted, alignSelf: "center" }}>The race is just starting</div>}
          {order.map((e) => (
            <div key={e.rank} style={{ display: "flex", flexDirection: "column", alignItems: "center", width: 330 }}>
              <Avatar avatar={e.flair?.avatar} frame={e.flair?.frame} size={e.rank === 1 ? 120 : 92} name={e.name} />
              <div style={{ display: "flex", ...display, fontSize: e.name.length > 11 ? 30 : 38, marginTop: 10, lineHeight: 1.1 }}>{e.name}</div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
                {e.flair && <LevelPill level={e.flair.level} size={18} />}
                <div style={{ display: "flex", fontSize: 24, color: C.muted }}>{e.value}</div>
              </div>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", width: "100%", height: height[e.rank] ?? 100, background: color[e.rank] ?? C.white, border: `5px solid ${C.ink}`, borderBottom: "0", borderRadius: "22px 22px 0 0", ...display, fontSize: 84 }}>
                {`#${e.rank}`}
              </div>
            </div>
          ))}
        </div>
      </div>
    </Frame>
  );
}
