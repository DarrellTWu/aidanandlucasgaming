"use server";

export interface PlaceBetInput {
  stake: number;
  legs: { selectionId: string; eventId: string; americanOdds: number; line: number | null }[];
}

export type PlaceBetResult = { ok: true; betId: string } | { ok: false; error: string };

/** PLACEHOLDER: integrator wires this to core validation + db transaction. */
export async function placeBetAction(input: PlaceBetInput): Promise<PlaceBetResult> {
  void input;
  return { ok: false, error: "not wired yet" };
}
