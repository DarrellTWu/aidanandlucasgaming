// Test databases. Imported by test files only (`@alg/db/testing`), never by app code.
//
// Default: a fresh in-memory PGlite per call (zero setup, what `pnpm test` uses).
// With TEST_DATABASE_URL set (a real Postgres server, e.g. the CI `postgres:16` service): each call
// creates its own database, cloned from a migrated template database, and talks to it through
// postgres-js, the production driver. This catches driver-specific bugs PGlite hides (audit PG-01).
//
// TEST_DATABASE_URL must point at an existing database (e.g. `.../postgres`) as a role that may
// CREATE DATABASE. Test databases are closed and dropped after each test by `testing-setup.ts`.
import { createHash, randomBytes } from "node:crypto";
import { readMigrationFiles } from "drizzle-orm/migrator";
import postgres from "postgres";
import { closeDb, createDb, migrate, MIGRATIONS_FOLDER, type Db } from "./client";

/** Session advisory-lock key for building the template ("alg-tmpl" as ASCII bytes). */
const TEMPLATE_LOCK_KEY = "7020599734436622956";

const open: { db: Db; name: string | null }[] = [];
let admin: postgres.Sql | null = null;
let templateName: Promise<string> | null = null;
let counter = 0;

const testUrl = () => process.env.TEST_DATABASE_URL?.trim() || null;

/** True when tests run against a real Postgres server (TEST_DATABASE_URL), false for PGlite. */
export const usingRealPostgres = () => testUrl() !== null;

function urlFor(base: string, database: string): string {
  const u = new URL(base);
  u.pathname = `/${database}`;
  return u.toString();
}

function adminSql(base: string): postgres.Sql {
  // One connection, so the session advisory lock below is held by the same session that releases it.
  admin ??= postgres(base, { max: 1, onnotice: () => {} });
  return admin;
}

/** Name of a migrated template database, built once per migration set (shared by all test workers). */
function ensureTemplate(base: string): Promise<string> {
  templateName ??= (async () => {
    const hash = createHash("sha256");
    for (const m of readMigrationFiles({ migrationsFolder: MIGRATIONS_FOLDER })) hash.update(m.hash);
    const name = `alg_test_tpl_${hash.digest("hex").slice(0, 12)}`;
    const sql = adminSql(base);
    await sql`select pg_advisory_lock(${TEMPLATE_LOCK_KEY}::bigint)`;
    try {
      const [exists] = await sql`select 1 from pg_database where datname = ${name}`;
      if (!exists) {
        // Build under a temporary name and rename at the end, so a crash never leaves a half-migrated template.
        const building = `${name}_building`;
        await sql.unsafe(`drop database if exists "${building}" with (force)`);
        await sql.unsafe(`create database "${building}"`);
        const db = createDb(urlFor(base, building));
        try {
          await migrate(db);
        } finally {
          await closeDb(db);
        }
        await sql.unsafe(`alter database "${building}" rename to "${name}"`);
      }
    } finally {
      await sql`select pg_advisory_unlock(${TEMPLATE_LOCK_KEY}::bigint)`;
    }
    return name;
  })();
  templateName.catch(() => (templateName = null));
  return templateName;
}

/**
 * A fresh, migrated database for one test. `{ empty: true }` skips the migrations (for testing `migrate`).
 * Closed (and on Postgres dropped) automatically after the test.
 */
export async function createTestDb(opts: { empty?: boolean } = {}): Promise<Db> {
  const base = testUrl();
  if (!base) {
    const db = createDb("pglite:memory");
    if (!opts.empty) await migrate(db);
    open.push({ db, name: null });
    return db;
  }
  const name = `alg_test_${process.pid}_${++counter}_${randomBytes(3).toString("hex")}`;
  const sql = adminSql(base);
  if (opts.empty) await sql.unsafe(`create database "${name}"`);
  else await sql.unsafe(`create database "${name}" template "${await ensureTemplate(base)}"`);
  const db = createDb(urlFor(base, name), { ...process.env, DB_POOL_MAX: "4" });
  open.push({ db, name });
  return db;
}

/** Closes (and drops, on Postgres) every database `createTestDb` handed out. Runs after each test. */
export async function releaseTestDbs(): Promise<void> {
  const dbs = open.splice(0);
  await Promise.all(dbs.map(({ db }) => closeDb(db).catch(() => {})));
  if (admin) for (const { name } of dbs) if (name) await admin.unsafe(`drop database if exists "${name}" with (force)`);
}

/** Closes the admin connection (end of a test file). */
export async function closeTestAdmin(): Promise<void> {
  const a = admin;
  admin = null;
  templateName = null;
  await a?.end();
}
