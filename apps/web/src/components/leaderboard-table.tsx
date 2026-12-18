import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { SEASON_PRIZE_LINES, type PlayerFlair } from "@alg/core";
import type { ScoreRow, SkillRowView, XpRowView } from "@/lib/types";
import { DiamondPin, FandomBadge, LevelChip, PlayerAvatar } from "@/components/player-flair";

export const profitText = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toLocaleString("en-US")}`;

export const sharpnessText = (z: number) => {
  const r = Math.round(z * 10) / 10 + 0;
  return `${r > 0 ? "+" : r < 0 ? "−" : ""}${Math.abs(r).toFixed(1)}`;
};
const pct = (x: number) => `${Math.round(x * 100)}%`;

const profile = (name: string) => `/u/${encodeURIComponent(name)}`;
const initials = (name: string) => name.replace(/[^A-Za-z0-9]/g, "").slice(0, 2).toUpperCase() || "?";
const AVATAR = ["#3fa37a", "#3b9bd0", "#e08a35", "#d9644e", "#b07ae0", "#e0b43b"];
const avatarColor = (name: string) => AVATAR[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % AVATAR.length];

function Avatar({ name, size = 28, flair }: { name: string; size?: number; flair?: PlayerFlair }) {
  if (flair) return <PlayerAvatar avatar={flair.avatar} frame={flair.frame} size={size} name={name} />;
  return (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0 items-center justify-center rounded-[30%] border-2 border-line font-display text-[11px] font-bold text-ink"
      style={{ width: size, height: size, background: avatarColor(name) }}
    >
      {size >= 40 ? initials(name) : null}
    </span>
  );
}

/** Sport-board marker: this player's main is the board's league, so they can win its prize. */
function TicketMark({ league }: { league?: string }) {
  if (!league) return null;
  const label = `Prize-eligible: ${league} is their main`;
  return (
    <span title={label} role="img" aria-label={label} className="inline-flex shrink-0 text-gold" data-testid="sport-prize-ticket">
      <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" stroke="#1d1b3a" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2.5a2.5 2.5 0 0 0 0 5V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2.5a2.5 2.5 0 0 0 0-5Z" />
        <path d="M14 6v12" strokeDasharray="2 2" fill="none" />
      </svg>
    </span>
  );
}

const YouChip = () => <span className="chip !min-h-0 !bg-teal !px-2 !py-0 !text-[11px] !text-ink">You</span>;

const RANK_BG: Record<number, string> = { 1: "bg-gold", 2: "bg-teal", 3: "bg-pink" };
function RankMark({ rank }: { rank: number | null }) {
  if (rank === null) return <span className="text-muted">—</span>;
  const bg = RANK_BG[rank];
  return bg ? (
    <span className={`inline-flex h-8 w-8 items-center justify-center rounded-full border-3 border-line font-display text-base font-bold ${bg}`}>{rank}</span>
  ) : (
    <span className="font-display text-base font-bold">{rank}</span>
  );
}

const rowCls = (mine: boolean) => `border-b-2 border-line/15 last:border-0${mine ? " bg-yellow/40" : ""}`;
const name = (n: string, mine: boolean, flair?: PlayerFlair, sportPrize?: string) => (
  <span className="flex items-center gap-2.5">
    <Avatar name={n} flair={flair} />
    <Link href={profile(n)} className="font-bold hover:text-accent hover:underline">{n}</Link>
    {flair && <LevelChip level={flair.level} />}
    {flair?.fandom.map((f) => <FandomBadge key={f.league} name={f.name} teamId={f.teamId} />)}
    {flair?.diamond && <DiamondPin id={flair.diamond} />}
    <TicketMark league={sportPrize} />
    {mine && <YouChip />}
  </span>
);

function Frame({ caption, head, children, colSpan, empty }: { caption: string; head: ReactNode; children: ReactNode; colSpan: number; empty: boolean }) {
  return (
    <div className="card overflow-x-auto !p-0">
      <table className="w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-surface-2 text-left text-xs font-extrabold uppercase tracking-wide text-muted">
          <tr className="border-b-3 border-line">{head}</tr>
        </thead>
        <tbody>
          {empty && (
            <tr>
              <td colSpan={colSpan} className="px-4 py-6 text-center font-bold text-muted">No players here yet.</td>
            </tr>
          )}
          {children}
        </tbody>
      </table>
    </div>
  );
}

const th = "px-4 py-3";

const lineLabel = (n: number) => (n === 1 ? "Champion" : `Top ${n}`);
/** The prize line (10 or 100) this row is the first to fall below, given the previous row's rank. */
function lineBefore(prev: ScoreRow | undefined, r: ScoreRow): number | null {
  if (!prev || prev.rank === null || r.rank === null) return null;
  return SEASON_PRIZE_LINES.filter((l) => l > 1).find((l) => prev.rank! <= l && r.rank! > l) ?? null;
}
function PrizeLine({ line, as: As }: { line: number; as: "li" | "tr" }) {
  const inner = (
    <span className="flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-wide text-accent">
      <span aria-hidden="true" className="h-0 flex-1 border-t-3 border-dashed border-accent" />
      <span>🎟️ {lineLabel(line)} prize line</span>
      <span aria-hidden="true" className="h-0 flex-1 border-t-3 border-dashed border-accent" />
    </span>
  );
  return As === "li" ? <li aria-label={`${lineLabel(line)} prize line`} className="px-1 py-1">{inner}</li> : (
    <tr aria-label={`${lineLabel(line)} prize line`}><td colSpan={4} className="bg-surface-2 px-4 py-1.5">{inner}</td></tr>
  );
}

/** Sticky "your row" bar for mobile when the viewer sits below the visible top rows. */
function PinnedRow({ row }: { row: ScoreRow }) {
  return (
    <div aria-label="Your row" className="sticky bottom-[88px] z-10 mt-3 sm:hidden">
      <div className="row flex min-h-12 items-center gap-2 !bg-yellow px-3 shadow-card">
        <span className="w-9 shrink-0 font-display text-base font-bold">{row.rank === null ? "—" : `#${row.rank}`}</span>
        <Avatar name={row.displayName} />
        <span className="min-w-0 flex-1 truncate font-bold">{row.displayName} <YouChip /></span>
        <span className={`font-display text-base font-bold tabular-nums ${row.profit >= 0 ? "text-accent" : "text-danger"}`}>{profitText(row.profit)}</span>
      </div>
    </div>
  );
}

/** Podium for the top three (profit board), all screen sizes. Display order 2-1-3. */
function Podium({ rows, viewerId }: { rows: ScoreRow[]; viewerId?: string | null }) {
  const order = [rows[1]!, rows[0]!, rows[2]!];
  const heights = ["h-[78px]", "h-[108px]", "h-[56px]"];
  const bgs = ["bg-teal", "bg-gold", "bg-pink"];
  return (
    <ol aria-label="Top three" className="mx-auto flex max-w-xl items-end gap-2.5 border-b-3 border-line px-2">
      {order.map((r, i) => (
        <li key={r.userId} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-0.5">
          <Avatar name={r.displayName} size={44} flair={r.flair} />
          <Link href={profile(r.displayName)} className="max-w-full truncate font-display text-[13px] font-semibold hover:underline">{r.displayName}</Link>
          {r.flair?.diamond && <DiamondPin id={r.flair.diamond} />}
          <TicketMark league={r.sportPrize} />
          {r.userId === viewerId && <YouChip />}
          <span className={`text-xs font-extrabold tabular-nums ${r.profit >= 0 ? "text-accent" : "text-danger"}`}>{profitText(r.profit)}</span>
          <div className={`flex w-full ${heights[i]} ${bgs[i]} items-start justify-center rounded-t-[14px] border-3 border-b-0 border-line pt-1.5 font-display text-3xl font-bold`}>
            <span className="sr-only">Rank </span>{r.rank}
          </div>
        </li>
      ))}
    </ol>
  );
}

export function LeaderboardTable({
  rows,
  ranked,
  caption,
  viewerId,
  podium = false,
  prizeLines = false,
  pinRow = null,
}: {
  rows: ScoreRow[];
  ranked: boolean;
  caption: string;
  viewerId?: string | null;
  /** Show the top three as a podium on mobile (the full board table stays on larger screens). */
  podium?: boolean;
  /** Draw dashed prize-line dividers (after rank 10 and 100). */
  prizeLines?: boolean;
  /** The viewer's row, pinned at the bottom on mobile (pass it only when it is outside the top rows). */
  pinRow?: ScoreRow | null;
}) {
  const usePodium = podium && ranked && rows.length >= 3;
  const rest = usePodium ? rows.slice(3) : rows;
  return (
    <div>
      {usePodium && <Podium rows={rows} viewerId={viewerId} />}
      {/* mobile list */}
      <ol start={usePodium ? 4 : 1} aria-label={`${caption} (list)`} className="space-y-2 pt-2 sm:hidden">
        {rest.length === 0 && !usePodium && <li className="row px-3 py-4 text-center font-bold text-muted">No players here yet.</li>}
        {rest.map((r, i) => {
          const mine = r.userId === viewerId;
          const line = prizeLines ? lineBefore(i === 0 ? (usePodium ? rows[2] : undefined) : rest[i - 1], r) : null;
          return (
            <Fragment key={r.userId}>
            {line !== null && <PrizeLine line={line} as="li" />}
            <li aria-current={mine ? "true" : undefined} className={`row flex min-h-12 items-center gap-2 px-3 ${mine ? "!bg-yellow/60" : ""}`}>
              <span className="w-8 shrink-0"><span className="sr-only">Rank </span><RankMark rank={r.rank} /></span>
              <Avatar name={r.displayName} flair={r.flair} />
              <span className="min-w-0 flex-1 truncate font-bold">
                <Link href={profile(r.displayName)} className="hover:underline">{r.displayName}</Link>
                {r.flair?.diamond && <> <DiamondPin id={r.flair.diamond} /></>}
              </span>
              <TicketMark league={r.sportPrize} />
              {mine && <YouChip />}
              <span className="text-xs font-bold tabular-nums text-muted">{r.settledBets} bets</span>
              <span className={`w-16 text-right font-display text-base font-bold tabular-nums ${r.profit >= 0 ? "text-accent" : "text-danger"}`}>{profitText(r.profit)}</span>
            </li>
            </Fragment>
          );
        })}
      </ol>
      {pinRow && <PinnedRow row={pinRow} />}
      {/* desktop table */}
      {/* With the podium showing, the table starts at rank 4 (the top three are not repeated). */}
      <div className={`${usePodium ? "pt-3 " : ""}hidden sm:block`} hidden={usePodium && rest.length === 0}>
        <Frame
          caption={caption}
          colSpan={4}
          empty={rows.length === 0}
          head={
            <>
              <th scope="col" className={`${th} w-20`}>{ranked ? "Rank" : "Status"}</th>
              <th scope="col" className={th}>Player</th>
              <th scope="col" className={`${th} text-right`}>Profit (coins)</th>
              <th scope="col" className={`${th} text-right`}>Settled bets</th>
            </>
          }
        >
          {rest.map((r, i) => {
            const mine = r.userId === viewerId;
            const line = prizeLines ? lineBefore(i === 0 ? (usePodium ? rows[2] : undefined) : rest[i - 1], r) : null;
            return (
              <Fragment key={r.userId}>
              {line !== null && <PrizeLine line={line} as="tr" />}
              <tr className={rowCls(mine)} aria-current={mine ? "true" : undefined}>
                <td className="px-4 py-2.5 tabular-nums"><RankMark rank={r.rank} /></td>
                <td className="px-4 py-2.5">{name(r.displayName, mine, r.flair, r.sportPrize)}</td>
                <td className={`px-4 py-2.5 text-right font-display text-base font-bold tabular-nums ${r.profit >= 0 ? "text-accent" : "text-danger"}`}>{profitText(r.profit)}</td>
                <td className="px-4 py-2.5 text-right font-bold tabular-nums">{r.settledBets}</td>
              </tr>
              </Fragment>
            );
          })}
        </Frame>
      </div>
    </div>
  );
}

export function SkillTable({
  rows,
  ranked,
  caption,
  viewerId,
}: {
  rows: SkillRowView[];
  ranked: boolean;
  caption: string;
  viewerId?: string | null;
}) {
  return (
    <div>
      <ol aria-label={`${caption} (list)`} className="space-y-2 sm:hidden">
        {rows.length === 0 && <li className="row px-3 py-4 text-center font-bold text-muted">No players here yet.</li>}
        {rows.map((r) => {
          const mine = r.userId === viewerId;
          return (
            <li key={r.userId} aria-current={mine ? "true" : undefined} className={`row flex min-h-14 items-center gap-2 px-3 py-1.5 ${mine ? "!bg-yellow/60" : ""}`}>
              <span className="w-8 shrink-0"><span className="sr-only">Rank </span><RankMark rank={r.rank} /></span>
              <Avatar name={r.displayName} flair={r.flair} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <Link href={profile(r.displayName)} className="truncate font-bold hover:underline">{r.displayName}</Link>
                  {r.flair?.diamond && <DiamondPin id={r.flair.diamond} />}
                  {mine && <YouChip />}
                </span>
                <span className="block text-xs font-bold text-muted">
                  {r.n === 0 ? "No graded legs" : `Hit rate ${pct(r.hitRate)} vs market ${pct(r.marketRate)} · ${r.n} legs`}
                </span>
              </span>
              <span className={`w-12 text-right font-display text-base font-bold tabular-nums ${r.z >= 0 ? "text-accent" : "text-danger"}`}>{r.n === 0 ? "—" : sharpnessText(r.z)}</span>
            </li>
          );
        })}
      </ol>
      <div className="hidden sm:block">
        <Frame
          caption={caption}
          colSpan={5}
          empty={rows.length === 0}
          head={
            <>
              <th scope="col" className={`${th} w-20`}>{ranked ? "Rank" : "Status"}</th>
              <th scope="col" className={th}>Player</th>
              <th scope="col" className={`${th} text-right`}>Sharpness</th>
              <th scope="col" className={`${th} text-right`}>Hit rate vs market</th>
              <th scope="col" className={`${th} text-right`}>Graded legs</th>
            </>
          }
        >
          {rows.map((r) => {
            const mine = r.userId === viewerId;
            return (
              <tr key={r.userId} className={rowCls(mine)} aria-current={mine ? "true" : undefined}>
                <td className="px-4 py-2.5 tabular-nums"><RankMark rank={r.rank} /></td>
                <td className="px-4 py-2.5">{name(r.displayName, mine, r.flair)}</td>
                <td className={`px-4 py-2.5 text-right font-display text-base font-bold tabular-nums ${r.z >= 0 ? "text-accent" : "text-danger"}`}>{r.n === 0 ? "—" : sharpnessText(r.z)}</td>
                <td className="px-4 py-2.5 text-right font-bold tabular-nums">{r.n === 0 ? "—" : `Hit rate ${pct(r.hitRate)} vs market ${pct(r.marketRate)}`}</td>
                <td className="px-4 py-2.5 text-right font-bold tabular-nums">{r.n}</td>
              </tr>
            );
          })}
        </Frame>
      </div>
    </div>
  );
}

export function XpTable({ rows, caption, viewerId }: { rows: XpRowView[]; caption: string; viewerId?: string | null }) {
  const xpText = (n: number) => n.toLocaleString("en-US");
  return (
    <div>
      <ol aria-label={`${caption} (list)`} className="space-y-2 sm:hidden">
        {rows.length === 0 && <li className="row px-3 py-4 text-center font-bold text-muted">No XP earned here yet.</li>}
        {rows.map((r) => {
          const mine = r.userId === viewerId;
          return (
            <li key={r.userId} aria-current={mine ? "true" : undefined} className={`row flex min-h-12 items-center gap-2 px-3 ${mine ? "!bg-yellow/60" : ""}`}>
              <span className="w-8 shrink-0"><span className="sr-only">Rank </span><RankMark rank={r.rank} /></span>
              <Avatar name={r.displayName} flair={r.flair} />
              <span className="min-w-0 flex-1 truncate font-bold">
                <Link href={profile(r.displayName)} className="hover:underline">{r.displayName}</Link>
              </span>
              {r.flair?.diamond && <DiamondPin id={r.flair.diamond} />}
              {mine && <YouChip />}
              <span className="w-20 text-right font-display text-base font-bold tabular-nums text-accent">{xpText(r.xp)} XP</span>
            </li>
          );
        })}
      </ol>
      <div className="hidden sm:block">
        <Frame
          caption={caption}
          colSpan={3}
          empty={rows.length === 0}
          head={
            <>
              <th scope="col" className={`${th} w-20`}>Rank</th>
              <th scope="col" className={th}>Player</th>
              <th scope="col" className={`${th} text-right`}>XP</th>
            </>
          }
        >
          {rows.map((r) => {
            const mine = r.userId === viewerId;
            return (
              <tr key={r.userId} className={rowCls(mine)} aria-current={mine ? "true" : undefined}>
                <td className="px-4 py-2.5 tabular-nums"><RankMark rank={r.rank} /></td>
                <td className="px-4 py-2.5">{name(r.displayName, mine, r.flair)}</td>
                <td className="px-4 py-2.5 text-right font-display text-base font-bold tabular-nums text-accent">{xpText(r.xp)}</td>
              </tr>
            );
          })}
        </Frame>
      </div>
    </div>
  );
}
