// Deploy-step migration: `pnpm db:migrate` (root) or `pnpm --filter @alg/db db:migrate`.
//
// URL precedence: MIGRATIONS_DATABASE_URL, then DATABASE_URL_UNPOOLED (set by Neon's Vercel
// integration), then DATABASE_URL. Prefer a direct (non-pooler) URL for DDL; the advisory lock taken
// by `migrate` is transaction-scoped, so a pooled URL also works.
import { closeDb, createDb, migrate } from "../src/client";

const url = process.env.MIGRATIONS_DATABASE_URL || process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!url) {
  console.error("db:migrate: set DATABASE_URL (or MIGRATIONS_DATABASE_URL / DATABASE_URL_UNPOOLED).");
  process.exit(1);
}
if (url.startsWith("pglite:") && url !== "pglite:memory") {
  console.warn("db:migrate: migrating a PGlite directory; stop `pnpm dev` first (PGlite is single-process).");
}

// One connection is enough for a single transaction, and keeps the deploy step light on the pooler.
const db = createDb(url, { ...process.env, DB_POOL_MAX: "1" });
try {
  const applied = await migrate(db, {
    onApplied: (tag, { outOfOrder }) =>
      console.log(`db:migrate: applied ${tag}${outOfOrder ? " (out of order: older than a migration already applied)" : ""}`),
  });
  console.log(applied === 0 ? "db:migrate: up to date." : `db:migrate: applied ${applied} migration(s).`);
} catch (e) {
  console.error("db:migrate failed:", e);
  process.exitCode = 1;
} finally {
  await closeDb(db);
}
