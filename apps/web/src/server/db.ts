import "server-only";
import fs from "node:fs";
import path from "node:path";
import { createDb, migrate, type Db } from "@alg/db";
import { installPushHook } from "./push-services";

interface DbHolder {
  db: Db;
  ready: Promise<void>;
}

// Stashed on globalThis so Next dev HMR / multiple route bundles share one connection.
const g = globalThis as unknown as { __algDb?: DbHolder };

/** Singleton database. Migrations are applied once; await `dbReady()` before the first query. */
function holder(): DbHolder {
  if (!g.__algDb) {
    const url = process.env.DATABASE_URL ?? "pglite:./.data/pglite";
    const dir = url.startsWith("pglite:") ? url.slice("pglite:".length) : "";
    if (dir && dir !== "memory") fs.mkdirSync(path.dirname(path.resolve(/*turbopackIgnore: true*/ dir)), { recursive: true });
    const db = createDb(url);
    installPushHook();
    // Bundled code can't rely on import.meta.url, so locate the SQL relative to the app dir (cwd = apps/web).
    const migrationsFolder =
      process.env.MIGRATIONS_DIR ?? path.resolve(/*turbopackIgnore: true*/ process.cwd(), "../../packages/db/drizzle");
    g.__algDb = { db, ready: migrate(db, { migrationsFolder }) };
    g.__algDb.ready.catch(() => {
      g.__algDb = undefined; // allow retry after a failed migration
    });
  }
  return g.__algDb;
}

/** The shared Db handle (synchronous, for wiring such as the auth adapter). */
export function getDb(): Db {
  return holder().db;
}

/** Resolves once migrations have been applied. */
export function dbReady(): Promise<void> {
  return holder().ready;
}

/** Db handle with migrations guaranteed applied. */
export async function getReadyDb(): Promise<Db> {
  const h = holder();
  await h.ready;
  return h.db;
}
