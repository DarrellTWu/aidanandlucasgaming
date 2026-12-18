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
    g.__algDb = { db, ready: runtimeMigrations(db) };
    g.__algDb.ready.catch(() => {
      g.__algDb = undefined; // allow retry after a failed migration
    });
  }
  return g.__algDb;
}

/**
 * Runtime auto-migrate (fallback for dev and simple hosts). `migrate` holds a Postgres advisory lock for
 * its transaction, so instances cold-starting together apply migrations once. In production prefer
 * `pnpm db:migrate` as a deploy step and set SKIP_RUNTIME_MIGRATIONS=1.
 */
async function runtimeMigrations(db: Db): Promise<void> {
  const skip = process.env.SKIP_RUNTIME_MIGRATIONS;
  if (skip === "1" || skip === "true") return;
  await migrate(db, { migrationsFolder: migrationsFolder() });
}

/**
 * Bundled code can't rely on import.meta.url, so the SQL is located from the working directory. That is
 * apps/web locally (`next dev` / `next start`) and the repo root on Vercel; next.config.ts traces
 * packages/db/drizzle into server bundles so it is present in either layout. MIGRATIONS_DIR overrides.
 */
function migrationsFolder(): string {
  if (process.env.MIGRATIONS_DIR) return process.env.MIGRATIONS_DIR;
  const cwd = process.cwd();
  const candidates = [
    path.resolve(/*turbopackIgnore: true*/ cwd, "../../packages/db/drizzle"),
    path.resolve(/*turbopackIgnore: true*/ cwd, "packages/db/drizzle"),
  ];
  return candidates.find((dir) => fs.existsSync(path.join(/*turbopackIgnore: true*/ dir, "meta/_journal.json"))) ?? candidates[0]!;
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
