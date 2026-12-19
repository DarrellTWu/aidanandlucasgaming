import Link from "next/link";
import { signOutAction } from "@/app/actions";
import { Stat } from "@/components/profile-parts";
import { profitText } from "@/components/leaderboard-table";
import { SharePicksToggle } from "@/components/share-picks-toggle";
import { ButtonLink } from "@/components/ui";
import { getProfile, getViewer } from "@/lib/data";
import { getPlayPanel } from "@/lib/health-data";
import { BreakForm, LimitsForm } from "@/components/health-forms";
import { PlaySummary } from "@/components/health-panels";
import { isOnBreak } from "@alg/core";
import { getNotificationPrefs } from "@alg/db";
import { NotificationPrefsForm } from "@/components/notification-prefs";
import { PushOptIn } from "@/components/push-opt-in";
import { getPushOptInProps } from "@/server/push-state";
import { getReadyDb } from "@/server/db";
import { FandomBadge, LevelChip, MainChip, PlayerAvatar } from "@/components/player-flair";
import { TodayPanel } from "@/components/today-panel";
import { getFlair, getTodayView } from "@/lib/progress-data";

export const metadata = { title: "Me" };
export const dynamic = "force-dynamic";

export default async function MePage() {
  const viewer = await getViewer();
  if (!viewer) {
    return (
      <div className="space-y-3">
        <h1 className="text-3xl">Me</h1>
        <p className="text-sm font-bold text-muted">
          <Link href="/sign-in?next=%2Fme" className="text-accent underline">Sign in</Link> to see your profile, bets and badges.
        </p>
      </div>
    );
  }
  const p = await getProfile(viewer.displayName);
  if (!p) return null;
  const { won, lost, push } = p.record;
  const latestRecap = p.recapSeasons[0];
  const profileHref = `/u/${encodeURIComponent(p.displayName)}`;
  const earned = p.achievements.filter((a) => a.earned).length;
  const play = await getPlayPanel(viewer.id);
  const flair = (await getFlair([viewer.id])).get(viewer.id) ?? null;
  const today = await getTodayView();
  const notificationPrefs = await getNotificationPrefs(await getReadyDb(), viewer.id);
  const pushProps = await getPushOptInProps(viewer.id);
  const now = new Date();
  const breakUntilLabel = isOnBreak(play.settings.breakUntil, now)
    ? play.settings.breakUntil!.toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
    : null;
  return (
    <div className="space-y-7">
      <header className="card flex flex-wrap items-center gap-4 p-4">
        <PlayerAvatar avatar={flair?.avatar ?? null} frame={flair?.frame} size={64} name={p.displayName} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="break-words text-2xl leading-tight sm:text-3xl">{p.displayName}</h1>
            {flair && <LevelChip level={flair.level} />}
            {flair?.fandom.map((f) => <FandomBadge key={f.league} name={f.name} teamId={f.teamId} />)}
            {flair?.main && <MainChip league={flair.main} own />}
          </div>
          {flair?.title && <p className="text-sm font-extrabold text-muted" data-testid="profile-title">{flair.title}</p>}
          <p className="text-sm font-bold text-muted tabular-nums">
            {p.followers} {p.followers === 1 ? "follower" : "followers"} &middot; {p.following} following
          </p>
        </div>
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          <ButtonLink href="/me/locker" variant="yellow" className="btn-sm">Locker</ButtonLink>
          <ButtonLink href={profileHref} variant="secondary" className="btn-sm">View public profile</ButtonLink>
        </div>
      </header>

      {today && <TodayPanel view={today} />}

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label={`${p.seasonLabel} profit`} value={p.profit === null ? "—" : `${profitText(p.profit)} coins`} />
        <Stat label="Season rank" value={p.rank === null ? "Unranked" : `#${p.rank}`} />
        <Stat label="Record (W-L-P)" value={`${won}-${lost}-${push}`} />
        <Stat label="Settled this season" value={String(p.seasonSettledBets)} />
      </dl>

      <nav aria-label="My pages">
        <ul className="grid gap-3 sm:grid-cols-3">
          <li>
            <Link href="/bets" className="panel flex min-h-14 items-center justify-between p-3 font-display text-lg font-semibold shadow-btn hover:bg-surface-2">
              My Bets <span aria-hidden="true">&rsaquo;</span>
            </Link>
          </li>
          {latestRecap ? (
            <li>
              <Link href={`${profileHref}/recap/${latestRecap.id}`} className="panel flex min-h-14 items-center justify-between p-3 font-display text-lg font-semibold shadow-btn hover:bg-surface-2">
                Season recap <span aria-hidden="true">&rsaquo;</span>
              </Link>
            </li>
          ) : (
            <li className="panel flex min-h-14 items-center justify-between border-dashed !border-muted bg-surface-2 p-3 font-display text-lg font-semibold text-muted">
              Season recap <span className="text-xs font-bold">After your first season</span>
            </li>
          )}
          <li>
            <Link href="/groups" className="panel flex min-h-14 items-center justify-between p-3 font-display text-lg font-semibold shadow-btn hover:bg-surface-2">
              My groups <span aria-hidden="true">&rsaquo;</span>
            </Link>
          </li>
        </ul>
      </nav>

      <section aria-labelledby="your-play" className="space-y-3">
        <h2 id="your-play" className="text-xl">Your play</h2>
        <PlaySummary summary={play.summary} />
        <p className="text-sm font-bold text-muted">
          New to odds? <Link href="/learn/odds" className="text-accent underline">How odds work (60 sec)</Link>
        </p>
      </section>

      <section aria-labelledby="badges" className="space-y-3">
        <h2 id="badges" className="text-xl">Badges ({earned} of {p.achievements.length})</h2>
        <Link href="/me/achievements" className="btn btn-secondary btn-sm" data-testid="achievements-link">
          See all achievements, rarity and your profile showcase
        </Link>
      </section>

      <section aria-labelledby="limits-heading" id="limits" className="scroll-mt-24 space-y-3">
        <h2 id="limits-heading" className="text-xl">Limits and breaks</h2>
        <p className="text-sm font-bold text-muted">
          All optional and all yours. Limits apply to every way of placing a bet, and nobody else sees them.
        </p>
        <LimitsForm initial={{ dailyBetLimit: play.settings.dailyBetLimit, reminderMinutes: play.settings.reminderMinutes }} />
        <BreakForm breakUntilLabel={breakUntilLabel} />
      </section>

      <section aria-labelledby="settings" className="space-y-3">
        <h2 id="settings" className="text-xl">Settings</h2>
        {p.shareOpenPicks !== null && <SharePicksToggle initial={p.shareOpenPicks} />}
        <NotificationPrefsForm initial={notificationPrefs} />
        <PushOptIn {...pushProps} variant="settings" />
        <p className="text-xs font-bold text-muted">
          Account ID: <code className="select-all break-all">{viewer.id}</code>
        </p>
        <form action={signOutAction}>
          <button type="submit" className="btn btn-secondary btn-sm">Sign out</button>
        </form>
      </section>
    </div>
  );
}
