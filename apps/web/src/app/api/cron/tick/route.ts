import { createHash, timingSafeEqual } from "node:crypto";
import { getReadyDb } from "@/server/db";
import { getProvider } from "@/server/provider";
import { tick } from "@/server/services";

export const dynamic = "force-dynamic";

/** Constant-time comparison (hashing first makes lengths equal and avoids leaking the secret's length). */
function secretMatches(provided: string | null, expected: string): boolean {
  const a = createHash("sha256").update(provided ?? "").digest();
  const b = createHash("sha256").update(`Bearer ${expected}`).digest();
  return timingSafeEqual(a, b);
}

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    // Fail closed in production: an unset secret must not leave the endpoint open.
    if (process.env.NODE_ENV === "production") return new Response("Cron secret not configured", { status: 503 });
  } else if (!secretMatches(req.headers.get("authorization"), secret)) {
    return new Response("Unauthorized", { status: 401 });
  }
  const db = await getReadyDb();
  // ran: false means another instance held the tick lease, so this call skipped (not an error).
  const { ran } = await tick(db, getProvider(), new Date());
  return Response.json({ ok: true, ran });
}
