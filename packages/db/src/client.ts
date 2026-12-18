import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { sql } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { drizzle as drizzlePostgres } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

/** Driver-agnostic Drizzle database (also accepts transactions). */
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

const drivers = new WeakMap<object, "pglite" | "postgres">();

// Plain path arithmetic (not `new URL("../drizzle", import.meta.url)`) so bundlers don't treat the
// folder as a module to resolve. Bundled apps pass `migrationsFolder` to `migrate` explicitly.
export const MIGRATIONS_FOLDER = join(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");

type Env = Record<string, string | undefined>;

export interface PostgresClientOptions {
  /** Max connections per process. Serverless instances each hold their own pool, so keep it small. */
  max: number;
  /** Named prepared statements. Must be off behind a transaction-mode pooler (PgBouncer, Neon "-pooler"). */
  prepare: boolean;
  /** Seconds before an idle connection is closed (lets serverless instances release connections). */
  idle_timeout: number;
  /** Seconds to wait for a new connection (covers a scaled-to-zero Neon compute waking up). */
  connect_timeout: number;
}

/** True for URLs that go through a transaction-mode pooler (Neon's "-pooler" host, or port 6432 = PgBouncer). */
export function looksPooled(url: string): boolean {
  try {
    const u = new URL(url);
    return u.hostname.includes("-pooler") || u.port === "6432";
  } catch {
    return false;
  }
}

/**
 * postgres-js settings from the URL and env:
 *  - DB_POOL_MAX (default 5): connections per process. Transactions hold one connection; independent
 *    queries issued in parallel (Promise.all) can use more.
 *  - DB_PREPARE ("0"/"1"): force prepared statements off/on. Default: off when the URL looks pooled.
 */
export function postgresOptions(url: string, env: Env = process.env): PostgresClientOptions {
  const max = Number.parseInt(env.DB_POOL_MAX ?? "", 10);
  const prepareEnv = env.DB_PREPARE?.trim();
  const prepare = prepareEnv === "0" || prepareEnv === "false" ? false : prepareEnv === "1" || prepareEnv === "true" ? true : !looksPooled(url);
  return {
    max: Number.isFinite(max) && max > 0 ? max : 5,
    prepare,
    idle_timeout: 20,
    connect_timeout: 15,
  };
}

/**
 * - undefined / "pglite:memory"  -> in-memory PGlite
 * - "pglite:./path"              -> on-disk PGlite directory
 * - anything else                -> postgres-js connection string (options from `postgresOptions`)
 */
export function createDb(url?: string, env: Env = process.env): Db {
  if (url === undefined || url.startsWith("pglite:")) {
    const target = url === undefined ? "memory" : url.slice("pglite:".length);
    const client = target === "" || target === "memory" ? new PGlite() : new PGlite(target);
    const db = drizzlePglite(client, { schema });
    drivers.set(db, "pglite");
    return db as unknown as Db;
  }
  // onnotice: drop server NOTICEs (e.g. "schema already exists, skipping" from the idempotent migrator).
  const client = postgres(url, { ...postgresOptions(url, env), onnotice: () => {} });
  const db = drizzlePostgres(client, { schema });
  drivers.set(db, "postgres");
  return db as unknown as Db;
}

/** Closes the underlying connection(s). For scripts; the app keeps its singleton open. */
export async function closeDb(db: Db): Promise<void> {
  const client = (db as unknown as { $client?: { end?: () => Promise<void>; close?: () => Promise<void> } }).$client;
  if (drivers.get(db) === "postgres") await client?.end?.();
  else await client?.close?.();
}

/** Arbitrary constant key for the migration advisory lock ("alg-migr" as ASCII bytes, fits in int8). */
export const MIGRATION_LOCK_KEY = 0x616c672d6d696772n;

const rowsOf = (res: unknown): Record<string, unknown>[] =>
  Array.isArray(res) ? (res as Record<string, unknown>[]) : ((res as { rows?: Record<string, unknown>[] }).rows ?? []);

/**
 * Apply generated SQL migrations from packages/db/drizzle (same bookkeeping table and rules as
 * drizzle's own migrator: `drizzle.__drizzle_migrations`, apply every migration newer than the last
 * recorded one).
 *
 * Everything runs in ONE transaction that first takes `pg_advisory_xact_lock`, so concurrent callers
 * (several serverless instances cold-starting at once, or a deploy step racing a running app) queue up:
 * the first applies the migrations, the rest then find nothing pending. A transaction-scoped lock also
 * works through a transaction-mode pooler (Neon "-pooler", PgBouncer), where session locks do not.
 * Returns how many migrations were applied.
 */
export async function migrate(db: Db, opts: { migrationsFolder?: string } = {}): Promise<number> {
  const migrationsFolder = opts.migrationsFolder ?? MIGRATIONS_FOLDER;
  if (!drivers.get(db)) throw new Error("migrate(db): db was not created by createDb");
  const migrations = readMigrationFiles({ migrationsFolder });
  return db.transaction(async (tx) => {
    await tx.execute(sql.raw(`select pg_advisory_xact_lock(${MIGRATION_LOCK_KEY})`));
    await tx.execute(sql`create schema if not exists "drizzle"`);
    await tx.execute(
      sql`create table if not exists "drizzle"."__drizzle_migrations" (id serial primary key, hash text not null, created_at bigint)`,
    );
    const [last] = rowsOf(await tx.execute(sql`select created_at from "drizzle"."__drizzle_migrations" order by created_at desc limit 1`));
    const lastMillis = last ? Number(last.created_at) : -Infinity;
    let applied = 0;
    for (const m of migrations) {
      if (m.folderMillis <= lastMillis) continue;
      for (const stmt of m.sql) if (stmt.trim()) await tx.execute(sql.raw(stmt));
      await tx.execute(sql`insert into "drizzle"."__drizzle_migrations" ("hash", "created_at") values (${m.hash}, ${m.folderMillis})`);
      applied++;
    }
    return applied;
  });
}
