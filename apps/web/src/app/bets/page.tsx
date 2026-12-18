import Link from "next/link";
import { getMyBetGroups, getMyBets, getViewer } from "@/lib/data";
import { BetsTabs } from "@/components/bets-tabs";
import { PushOptIn } from "@/components/push-opt-in";
import { getPushOptInProps } from "@/server/push-state";

export const dynamic = "force-dynamic";

export default async function BetsPage() {
  const viewer = await getViewer();
  if (!viewer) {
    return (
      <div>
        <h1 className="mb-4 text-3xl">My Bets</h1>
        <p className="text-sm text-muted">
          <Link href="/sign-in" className="text-accent underline">Sign in</Link> to see your bets.
        </p>
      </div>
    );
  }
  const [bets, groups] = await Promise.all([getMyBets(), getMyBetGroups()]);
  // After the first settled bet, offer pings once (non-blocking; the browser prompt only appears on the button click).
  const hasSettled = bets.some((b) => b.status !== "open");
  const push = hasSettled ? await getPushOptInProps(viewer.id) : null;
  return (
    <div>
      <h1 className="mb-4 text-3xl">My Bets</h1>
      {push && (
        <div className="mb-4">
          <PushOptIn {...push} variant="card" />
        </div>
      )}
      <BetsTabs bets={bets} groups={groups} />
    </div>
  );
}
