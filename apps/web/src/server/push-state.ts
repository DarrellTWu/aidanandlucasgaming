import "server-only";
import { getPushPrefs, hasPushSubscription } from "@alg/db";
import { getReadyDb } from "./db";
import { getVapid } from "./push-services";

/** Props for <PushOptIn/>: the public VAPID key (null when push is disabled), whether the player opted in, and their category choices. */
export async function getPushOptInProps(userId: string) {
  const vapid = getVapid();
  if (!vapid) return { vapidPublicKey: null, subscribed: false, prefs: { bets: true, competitions: true, social: true, achievements: true } };
  const db = await getReadyDb();
  return { vapidPublicKey: vapid.publicKey, subscribed: await hasPushSubscription(db, userId), prefs: await getPushPrefs(db, userId) };
}
