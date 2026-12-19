// The migration runner (audit O-01): apply by hash in journal order, refuse a diverged history.
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { afterEach, describe, expect, it } from "vitest";
import { MIGRATIONS_FOLDER, MigrationHistoryError, migrate, type Db } from "./client";
import { createTestDb } from "./testing";

const rowsOf = (res: unknown): Record<string, unknown>[] =>
  Array.isArray(res) ? (res as Record<string, unknown>[]) : ((res as { rows?: Record<string, unknown>[] }).rows ?? []);

async function recorded(db: Db): Promise<{ hash: string; created_at: number }[]> {
  const rows = rowsOf(await db.execute(`select hash, created_at from "drizzle"."__drizzle_migrations" order by id`));
  return rows.map((r) => ({ hash: String(r.hash), created_at: Number(r.created_at) }));
}

async function tables(db: Db): Promise<string[]> {
  const rows = rowsOf(await db.execute(`select table_name from information_schema.tables where table_schema = 'public' order by table_name`));
  return rows.map((r) => String(r.table_name));
}

interface Fake {
  tag: string;
  when: number;
  sql: string;
}

const folders: string[] = [];
afterEach(() => {
  for (const f of folders.splice(0)) rmSync(f, { recursive: true, force: true });
});

/** A drizzle-kit shaped migrations folder (journal + .sql files), journal order as given. */
function writeFolder(migrations: Fake[], folder?: string): string {
  const dir = folder ?? mkdtempSync(join(tmpdir(), "alg-migrations-"));
  if (!folder) folders.push(dir);
  mkdirSync(join(dir, "meta"), { recursive: true });
  for (const m of migrations) writeFileSync(join(dir, `${m.tag}.sql`), m.sql);
  const entries = migrations.map((m, idx) => ({ idx, version: "7", when: m.when, tag: m.tag, breakpoints: true }));
  writeFileSync(join(dir, "meta", "_journal.json"), JSON.stringify({ version: "7", dialect: "postgresql", entries }));
  return dir;
}

const A: Fake = { tag: "0000_a", when: 1_000, sql: `CREATE TABLE "mig_a" ("id" integer);` };
const B: Fake = { tag: "0001_b", when: 2_000, sql: `CREATE TABLE "mig_b" ("id" integer);--> statement-breakpoint\nINSERT INTO "mig_b" VALUES (1);` };
const C: Fake = { tag: "0002_c", when: 3_000, sql: `CREATE TABLE "mig_c" ("id" integer);` };

describe("migrate (journal-order, hash-based)", () => {
  it("migrates a fresh database with the real migrations, then is a no-op", async () => {
    const db = await createTestDb({ empty: true });
    const files = readMigrationFiles({ migrationsFolder: MIGRATIONS_FOLDER });
    expect(await migrate(db)).toBe(files.length);
    expect(await migrate(db)).toBe(0);
    expect((await recorded(db)).map((r) => r.hash)).toEqual(files.map((m) => m.hash));
  });

  it("applies a fresh database in journal order and re-running is a no-op", async () => {
    const db = await createTestDb({ empty: true });
    const folder = writeFolder([A, B, C]);
    const tags: string[] = [];
    expect(await migrate(db, { migrationsFolder: folder, onApplied: (t) => tags.push(t) })).toBe(3);
    expect(tags).toEqual(["0000_a", "0001_b", "0002_c"]);
    expect(await migrate(db, { migrationsFolder: folder })).toBe(0);
    expect(await recorded(db)).toHaveLength(3);
    expect(await tables(db)).toEqual(["mig_a", "mig_b", "mig_c"]);
  });

  it("applies a migration merged in after a newer one was already applied", async () => {
    const db = await createTestDb({ empty: true });
    // The database is at A and C (C came from a branch merged first)...
    expect(await migrate(db, { migrationsFolder: writeFolder([A, C]) })).toBe(2);
    // ...then B (older timestamp) lands from a branch merged later, between A and C in the journal.
    const applied: [string, boolean][] = [];
    const folder = writeFolder([A, B, C]);
    expect(await migrate(db, { migrationsFolder: folder, onApplied: (t, { outOfOrder }) => applied.push([t, outOfOrder]) })).toBe(1);
    expect(applied).toEqual([["0001_b", true]]);
    expect(await tables(db)).toEqual(["mig_a", "mig_b", "mig_c"]);
    expect(rowsOf(await db.execute(`select count(*)::int as n from "mig_b"`))[0]!.n).toBe(1);
    expect(await migrate(db, { migrationsFolder: folder })).toBe(0);
  });

  it("refuses a diverged history, naming the unknown hash, and applies nothing", async () => {
    const db = await createTestDb({ empty: true });
    // A preview branch migrated with a migration that was later dropped/regenerated on main.
    const gone: Fake = { tag: "0001_gone", when: 1_500, sql: `CREATE TABLE "mig_gone" ("id" integer);` };
    await migrate(db, { migrationsFolder: writeFolder([A, gone]) });
    const goneHash = (await recorded(db))[1]!.hash;

    const run = migrate(db, { migrationsFolder: writeFolder([A, B, C]) });
    await expect(run).rejects.toBeInstanceOf(MigrationHistoryError);
    await expect(migrate(db, { migrationsFolder: writeFolder([A, B, C]) })).rejects.toThrow(goneHash);
    // The transaction rolled back: B and C were not applied.
    expect(await tables(db)).toEqual(["mig_a", "mig_gone"]);
    expect(await recorded(db)).toHaveLength(2);
  });

  it("accepts a database AHEAD of this code (rollback to the previous build) with a warning", async () => {
    const db = await createTestDb({ empty: true });
    await migrate(db, { migrationsFolder: writeFolder([A, B, C]) });
    const warnings: string[] = [];
    // The previous build's journal ends at B; the database also has C.
    expect(await migrate(db, { migrationsFolder: writeFolder([A, B]), onWarning: (w) => warnings.push(w) })).toBe(0);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/ahead of this code/);
  });

  it("still refuses when the database has a newer unknown migration but lacks one of this code's", async () => {
    const db = await createTestDb({ empty: true });
    await migrate(db, { migrationsFolder: writeFolder([A, C]) });
    // This code has A, B; the database has A, C (C unknown here, B missing there): diverged, not ahead.
    await expect(migrate(db, { migrationsFolder: writeFolder([A, B]), onWarning: () => {} })).rejects.toBeInstanceOf(MigrationHistoryError);
    expect(await tables(db)).toEqual(["mig_a", "mig_c"]);
  });

  it("points at the journal entry when a migration file was edited after it was applied", async () => {
    const db = await createTestDb({ empty: true });
    await migrate(db, { migrationsFolder: writeFolder([A, B]) });
    const edited: Fake = { ...B, sql: `CREATE TABLE "mig_b" ("id" bigint);` };
    await expect(migrate(db, { migrationsFolder: writeFolder([A, edited]) })).rejects.toThrow(/same created_at as 0001_b/);
  });

  it("picks up a database migrated by the previous (newest-timestamp) runner", async () => {
    const db = await createTestDb({ empty: true });
    // What the old runner left behind: the same table, one (hash, created_at) row per applied file.
    const [a] = readMigrationFiles({ migrationsFolder: writeFolder([A]) });
    await db.execute(`create schema "drizzle"`);
    await db.execute(`create table "drizzle"."__drizzle_migrations" (id serial primary key, hash text not null, created_at bigint)`);
    await db.execute(`create table "mig_a" ("id" integer)`);
    await db.execute(`insert into "drizzle"."__drizzle_migrations" (hash, created_at) values ('${a!.hash}', ${a!.folderMillis})`);
    expect(await migrate(db, { migrationsFolder: writeFolder([A, B]) })).toBe(1);
    expect(await tables(db)).toEqual(["mig_a", "mig_b"]);
  });

  it("rejects two migrations with identical SQL (the table could not tell them apart)", async () => {
    const db = await createTestDb({ empty: true });
    const dup: Fake = { ...A, tag: "0001_dup", when: 2_000 };
    await expect(migrate(db, { migrationsFolder: writeFolder([A, dup]) })).rejects.toThrow(/0000_a and 0001_dup have identical SQL/);
  });
});
