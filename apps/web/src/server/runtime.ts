import "server-only";
import { getReadyDb } from "./db";
import { getProvider } from "./provider";
import { tick } from "./services";

/** Ready database after a lazy tick (cheap when fresh). Failures in tick never break page loads. */
export async function getDbAfterTick() {
  const db = await getReadyDb();
  try {
    await tick(db, getProvider(), new Date());
  } catch (e) {
    console.error("[tick] failed", e);
  }
  return db;
}
