import { recordActivityPing } from "@alg/db";
import { getViewer } from "@/lib/data";
import { getReadyDb } from "@/server/db";

export const dynamic = "force-dynamic";

/**
 * Own-data activity ping (ADR 0010): the page calls this about once a minute while it is visible, so the
 * player can see roughly how long they have played. The database throttles to one counted ping a minute.
 * No third-party analytics and nothing is sent anywhere but our own database.
 */
export async function POST() {
  const viewer = await getViewer();
  if (!viewer) return new Response(null, { status: 204 });
  await recordActivityPing(await getReadyDb(), viewer.id, new Date());
  return new Response(null, { status: 204 });
}
