import { getMyBets } from "@/lib/data";
import { BetsTabs } from "@/components/bets-tabs";

export default async function BetsPage() {
  const bets = await getMyBets();
  return (
    <div>
      <h1 className="mb-4 text-xl font-semibold">My Bets</h1>
      <BetsTabs bets={bets} />
    </div>
  );
}
