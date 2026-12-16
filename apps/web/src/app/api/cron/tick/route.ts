import { getReadyDb } from "@/server/db";
import { getProvider } from "@/server/provider";
import { tick } from "@/server/services";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response("Unauthorized", { status: 401 });
  }
  const db = await getReadyDb();
  await tick(db, getProvider(), new Date());
  return Response.json({ ok: true });
}
