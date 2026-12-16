import type { Metadata } from "next";
import "./globals.css";
import { getWallet } from "@/lib/data";
import { SlipProvider } from "@/components/slip-context";
import { NavBar } from "@/components/nav-bar";
import { BetSlip, MobileSlipBar } from "@/components/bet-slip";

export const metadata: Metadata = {
  title: "Aidan & Lucas Gaming",
  description: "A play-money sportsbook. Coins have no cash value.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const wallet = await getWallet();
  return (
    <html lang="en">
      <body className="min-h-screen font-sans antialiased">
        <SlipProvider>
          <NavBar balance={wallet.balance} />
          <div className="mx-auto flex w-full max-w-6xl gap-6 px-4 pb-32 pt-6 lg:pb-12">
            <main className="min-w-0 flex-1">{children}</main>
            <aside className="hidden w-80 shrink-0 lg:block" aria-label="Bet slip">
              <div className="sticky top-20">
                <BetSlip />
              </div>
            </aside>
          </div>
          <MobileSlipBar />
          <footer className="border-t border-line px-4 py-4 pb-24 text-center text-xs text-muted lg:pb-4">
            Play money only. Coins have no cash value and can&apos;t be bought or withdrawn.
          </footer>
        </SlipProvider>
      </body>
    </html>
  );
}
