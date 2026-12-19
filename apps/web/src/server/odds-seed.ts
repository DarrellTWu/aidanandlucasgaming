// ODDS_SEED resolution and the production guard (audit D-02/S-01). No "server-only" import: the dev seed
// script uses it too. The simulated feed is a pure function of the seed, so whoever knows the seed knows every
// future result (ADR 0003): in production the seed must be a long secret that appears nowhere public.

/** Values that have been public (docs, .env.example, tests, the provider's default): never acceptable in production. */
export const PUBLIC_ODDS_SEEDS: readonly string[] = ["alpha", "test", "default", "e2e", "test-seed", "beta", "changeme"];
/** Minimum production seed length. `openssl rand -hex 32` gives 64 characters. */
export const MIN_ODDS_SEED_LENGTH = 32;
/** Seed used outside production when ODDS_SEED is unset (local dev, tests). Public, so production refuses it. */
export const DEV_ODDS_SEED = "alpha";

type Env = Record<string, string | undefined>;

export function isProductionEnv(env: Env = process.env): boolean {
  return env.NODE_ENV === "production" || env.VERCEL_ENV === "production";
}

/** Why `seed` is unacceptable in production, or null when it is fine. */
export function oddsSeedProblem(seed: string | undefined): string | null {
  if (seed === undefined || seed.trim() === "") return "ODDS_SEED is not set";
  if (PUBLIC_ODDS_SEEDS.includes(seed.trim().toLowerCase())) return `ODDS_SEED is a publicly known value ("${seed.trim()}")`;
  if (seed.length < MIN_ODDS_SEED_LENGTH) return `ODDS_SEED is shorter than ${MIN_ODDS_SEED_LENGTH} characters`;
  return null;
}

/**
 * The odds seed to use. Outside production an unset seed falls back to DEV_ODDS_SEED. In production
 * (NODE_ENV=production or VERCEL_ENV=production, which includes Vercel previews and `next start`) it throws
 * unless ODDS_SEED is set, not a known public value, and at least MIN_ODDS_SEED_LENGTH characters long.
 */
export function resolveOddsSeed(env: Env = process.env): string {
  const seed = env.ODDS_SEED;
  if (!isProductionEnv(env)) return seed && seed.trim() !== "" ? seed : DEV_ODDS_SEED;
  const problem = oddsSeedProblem(seed);
  if (problem)
    throw new Error(
      `${problem}. Refusing to start: anyone who knows the seed can compute every result in advance. ` +
        `Set ODDS_SEED to a secret of at least ${MIN_ODDS_SEED_LENGTH} characters (openssl rand -hex 32). ` +
        `Changing it voids open bets on unplayed games (docs/HANDOFF.md, "Odds seed").`,
    );
  return seed!;
}
