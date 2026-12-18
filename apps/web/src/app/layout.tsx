import Link from "next/link";
import type { Metadata, Viewport } from "next";
import "@fontsource/fredoka/latin-500.css";
import "@fontsource/fredoka/latin-600.css";
import "@fontsource/fredoka/latin-700.css";
import "@fontsource/nunito/latin-600.css";
import "@fontsource/nunito/latin-700.css";
import "@fontsource/nunito/latin-800.css";
import "./globals.css";
import { getSlipWallets, getUnreadNotificationCount, getViewer, getWallet } from "@/lib/data";
import { SlipProvider } from "@/components/slip-context";
import { MobileTabBar, NavBar } from "@/components/nav-bar";
import { SlipDock } from "@/components/slip-dock";
import { BetSlip, MobileSlipBar } from "@/components/bet-slip";
import { ActivityPing } from "@/components/activity-ping";
import { ReminderBanner } from "@/components/health-panels";
import { LevelUpSheet } from "@/components/level-up-sheet";
import { LeaderboardVisit } from "@/components/leaderboard-visit";
import { ShareRefProvider } from "@/components/share-button";
import { RefCapture } from "@/components/ref-capture";
import { getViewerProgress } from "@/lib/progress-data";

export const metadata: Metadata = {
  title: "Aidan & Lucas Gaming",
  description: "A play-money sportsbook. Coins have no cash value.",
};

// viewport-fit=cover lets env(safe-area-inset-*) report the iOS home-indicator inset.
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [viewer, wallet, slipWallets, unread, progress] = await Promise.all([getViewer(), getWallet(), getSlipWallets(), getUnreadNotificationCount(), getViewerProgress()]);
  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col antialiased">
        <ShareRefProvider value={viewer?.displayName ?? null}>
        {!viewer && <RefCapture />}
        <SlipProvider wallets={slipWallets}>
          <NavBar viewer={viewer} balance={wallet?.balance ?? null} unread={unread} progress={progress} />
          <div className="mx-auto flex w-full max-w-[1380px] flex-1 items-start gap-7 px-4 pb-44 pt-6 sm:px-8 lg:pb-0">
            <main className="min-w-0 flex-1 lg:pb-12">
              <ReminderBanner />
              {children}
            </main>
            <SlipDock>
              {/* Sticky below the header. The max height leaves room for the footer, so the slip never rides up under the header at the end of the page. */}
              <div className="sticky top-24 flex max-h-[calc(100dvh-10.5rem)] flex-col pb-2">
                <BetSlip signedIn={viewer !== null} seasonBalance={wallet?.balance ?? null} />
              </div>
            </SlipDock>
          </div>
          <MobileSlipBar signedIn={viewer !== null} seasonBalance={wallet?.balance ?? null} />
          <MobileTabBar viewer={viewer} />
          {viewer && <ActivityPing />}
          {viewer && <LeaderboardVisit />}
          {progress?.levelUp && <LevelUpSheet level={progress.levelUp.level} unlocks={progress.levelUp.unlocks} profilePath={`/u/${encodeURIComponent(viewer?.displayName ?? "")}`} />}
          <footer className="border-t-3 border-line bg-surface-2 px-4 py-4 pb-24 text-center text-xs font-bold text-muted lg:pb-4">
            Play money only. Coins have no cash value and can&apos;t be bought or withdrawn.{" "}
            <Link href="/learn/odds" className="underline">How odds work</Link>
          </footer>
        </SlipProvider>
        </ShareRefProvider>
      </body>
    </html>
  );
}
