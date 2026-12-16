// Display text for a bet's status. "Closed" = settled early with Close bet (ADR 0008); never "cash out".
export type BetStatusKey = "open" | "won" | "lost" | "push" | "void" | "closed";

const BASE: Record<Exclude<BetStatusKey, "closed">, string> = { open: "Open", won: "Won", lost: "Lost", push: "Push", void: "Void" };

/** Net coins of a closed bet, signed with a real minus sign: "+120" or "−45" (0 shows "+0"). */
export function signedCoins(n: number): string {
  return n < 0 ? `−${Math.abs(n).toLocaleString("en-US")}` : `+${n.toLocaleString("en-US")}`;
}

/** "Won", "Lost", ... or "Closed · +N" / "Closed · −N" (net of stake). */
export function statusLabel(status: BetStatusKey, stake: number, payout: number | null): string {
  if (status !== "closed") return BASE[status];
  return `Closed · ${signedCoins((payout ?? 0) - stake)}`;
}
