import Link from "next/link";
import { getMyBets, getViewer } from "@/lib/data";
import { BetsTabs } from "@/components/bets-tabs";

export const dynamic = "force-dynamic";

export default async function BetsPage() {
  const viewer = await getViewer();
  if (!viewer) {
    return (
      <div>
        <h1 className="mb-4 text-xl font-semibold">My Bets</h1>
        <p className="text-sm text-muted">
          <Link href="/sign-in" className="text-accent underline">Sign in</Link> to see your bets.
        </p>
      </div>
    );
  }
  const bets = await getMyBets();
  return (
    <div>
      <h1 className="mb-4 text-xl font-semibold">My Bets</h1>
      <BetsTabs bets={bets} />
    </div>
  );
}
