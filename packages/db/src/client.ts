import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { drizzle as drizzlePostgres } from "drizzle-orm/postgres-js";
import { migrate as migratePostgres } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import * as schema from "./schema";

/** Driver-agnostic Drizzle database (also accepts transactions). */
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

const drivers = new WeakMap<object, "pglite" | "postgres">();

// Plain path arithmetic (not `new URL("../drizzle", import.meta.url)`) so bundlers don't treat the
// folder as a module to resolve. Bundled apps pass `migrationsFolder` to `migrate` explicitly.
export const MIGRATIONS_FOLDER = join(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");

/**
 * - undefined / "pglite:memory"  -> in-memory PGlite
 * - "pglite:./path"              -> on-disk PGlite directory
 * - anything else                -> postgres-js connection string
 */
export function createDb(url?: string): Db {
  if (url === undefined || url.startsWith("pglite:")) {
    const target = url === undefined ? "memory" : url.slice("pglite:".length);
    const client = target === "" || target === "memory" ? new PGlite() : new PGlite(target);
    const db = drizzlePglite(client, { schema });
    drivers.set(db, "pglite");
    return db as unknown as Db;
  }
  const client = postgres(url);
  const db = drizzlePostgres(client, { schema });
  drivers.set(db, "postgres");
  return db as unknown as Db;
}

/** Apply generated SQL migrations from packages/db/drizzle. */
export async function migrate(db: Db, opts: { migrationsFolder?: string } = {}): Promise<void> {
  const migrationsFolder = opts.migrationsFolder ?? MIGRATIONS_FOLDER;
  const driver = drivers.get(db);
  if (!driver) throw new Error("migrate(db): db was not created by createDb");
  if (driver === "pglite") {
    await migratePglite(db as never, { migrationsFolder });
  } else {
    await migratePostgres(db as never, { migrationsFolder });
  }
}
