import { BoardTabs } from "@/components/board-tabs";
import { FuturesBoard } from "@/components/futures-board";
import { getFuturesBoard, getViewer } from "@/lib/data";

export const dynamic = "force-dynamic";
export const metadata = { title: "Futures" };

export default async function FuturesPage() {
  const [markets, viewer] = await Promise.all([getFuturesBoard(), getViewer()]);
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-4xl">Futures</h1>
        <p className="mt-1 text-[15px] font-bold text-muted">Pick who wins the most games this month. Single bets only, and they settle when the month ends.</p>
      </header>
      <BoardTabs active="futures" />
      <FuturesBoard markets={markets} signedIn={viewer !== null} />
    </div>
  );
}
