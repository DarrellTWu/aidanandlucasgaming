import type { Metadata, Viewport } from "next";
import "./globals.css";
import { getSlipWallets, getViewer, getWallet } from "@/lib/data";
import { SlipProvider } from "@/components/slip-context";
import { MobileTabBar, NavBar } from "@/components/nav-bar";
import { BetSlip, MobileSlipBar } from "@/components/bet-slip";

export const metadata: Metadata = {
  title: "Aidan & Lucas Gaming",
  description: "A play-money sportsbook. Coins have no cash value.",
};

// viewport-fit=cover lets env(safe-area-inset-*) report the iOS home-indicator inset.
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [viewer, wallet, slipWallets] = await Promise.all([getViewer(), getWallet(), getSlipWallets()]);
  return (
    <html lang="en">
      <body className="min-h-screen font-sans antialiased">
        <SlipProvider wallets={slipWallets}>
          <NavBar viewer={viewer} balance={wallet?.balance ?? null} />
          <div className="mx-auto flex w-full max-w-6xl gap-6 px-4 pb-44 pt-6 lg:pb-12">
            <main className="min-w-0 flex-1">{children}</main>
            <aside className="hidden w-80 shrink-0 lg:block" aria-label="Bet slip">
              <div className="sticky top-20">
                <BetSlip signedIn={viewer !== null} seasonBalance={wallet?.balance ?? null} />
              </div>
            </aside>
          </div>
          <MobileSlipBar signedIn={viewer !== null} seasonBalance={wallet?.balance ?? null} />
          <MobileTabBar />
          <footer className="border-t border-line px-4 py-4 text-center text-xs text-muted pb-44 lg:pb-4">
            Play money only. Coins have no cash value and can&apos;t be bought or withdrawn.
          </footer>
        </SlipProvider>
      </body>
    </html>
  );
}
