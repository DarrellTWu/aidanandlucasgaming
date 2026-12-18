import "server-only";
import { headers } from "next/headers";
import { BETA_CODE_ATTEMPT_BURST, BETA_CODE_ATTEMPT_WINDOW_S, BETA_WAITLIST_BURST, BETA_WAITLIST_WINDOW_S } from "@alg/core";
import { Redis } from "@upstash/redis";
import { createTokenBucketLimiter, type RateLimiter, type RateLimitPolicy } from "@/lib/rate-limit";
import { limiterFromEnv } from "@/lib/rate-limit-redis";

export * from "@/lib/rate-limit";

/** Named policies. Tune here. `capacity` = burst size, `refillPerSec` = sustained rate. */
export const POLICIES = {
  signIn: { name: "sign-in", capacity: 8, refillPerSec: 8 / 300 }, // 8 burst, then 1 per ~37s
  signUp: { name: "sign-up", capacity: 5, refillPerSec: 5 / 3600 },
  placeBet: { name: "place-bet", capacity: 20, refillPerSec: 1 }, // burst 20, 1/s sustained
  groupCreate: { name: "group-create", capacity: 5, refillPerSec: 5 / 3600 },
  groupJoin: { name: "group-join", capacity: 10, refillPerSec: 10 / 600 },
  contestCreate: { name: "contest-create", capacity: 10, refillPerSec: 10 / 3600 },
  contestAccept: { name: "contest-accept", capacity: 20, refillPerSec: 20 / 600 },
  contestJoin: { name: "contest-join", capacity: 30, refillPerSec: 30 / 600 },
  poolCreate: { name: "pool-create", capacity: 10, refillPerSec: 10 / 3600 },
  poolJoin: { name: "pool-join", capacity: 30, refillPerSec: 30 / 600 },
  poolPick: { name: "pool-pick", capacity: 60, refillPerSec: 1 }, // picks are cheap to edit; keep bursts generous
  tailPrepare: { name: "tail-prepare", capacity: 30, refillPerSec: 30 / 600 },
  react: { name: "react", capacity: 60, refillPerSec: 1 },
  follow: { name: "follow", capacity: 30, refillPerSec: 30 / 600 },
  settings: { name: "settings", capacity: 10, refillPerSec: 10 / 300 },
  joinPreview: { name: "join-preview", capacity: 30, refillPerSec: 30 / 600 },
  betaCode: { name: "beta-code", capacity: BETA_CODE_ATTEMPT_BURST, refillPerSec: BETA_CODE_ATTEMPT_BURST / BETA_CODE_ATTEMPT_WINDOW_S },
  betaWaitlist: { name: "beta-waitlist", capacity: BETA_WAITLIST_BURST, refillPerSec: BETA_WAITLIST_BURST / BETA_WAITLIST_WINDOW_S },
  authApi: { name: "auth-api", capacity: 30, refillPerSec: 30 / 60 },
} satisfies Record<string, RateLimitPolicy>;

const g = globalThis as unknown as { __algLimiter?: RateLimiter };

/**
 * The process-wide limiter. With Upstash Redis configured (UPSTASH_REDIS_REST_URL/TOKEN, or the
 * KV_REST_API_URL/TOKEN names Vercel's integration injects) buckets are shared and durable across
 * instances. Otherwise (dev/tests) they are in-memory and PER PROCESS.
 *
 * Fail open: if Redis errors, that call falls back to the in-memory limiter (and logs). A broken
 * limiter store must not take the site down; the cost is looser limits while it is unreachable.
 */
export function getLimiter(): RateLimiter {
  return (g.__algLimiter ??= limiterFromEnv(process.env, {
    memory: createTokenBucketLimiter(),
    createRedis: (url, token) => new Redis({ url, token }),
    onError: (e) => console.error("[rate-limit] Redis error, failing open to in-memory limiter:", e),
  }));
}

/** Best-effort client IP. Only trusts proxy headers set by the platform; falls back to "unknown". */
export async function clientIp(): Promise<string> {
  const h = await headers();
  return ipFromHeaders(h);
}

export function ipFromHeaders(h: Headers): string {
  const xff = h.get("x-forwarded-for");
  // The right-most entry is the one appended by our own edge/proxy; left entries are client-supplied.
  const last = xff?.split(",").pop()?.trim();
  return last || h.get("x-real-ip")?.trim() || "unknown";
}

export async function limitByIp(policy: RateLimitPolicy): Promise<boolean> {
  return (await getLimiter().consume(policy, `ip:${await clientIp()}`)).allowed;
}

export async function limitByUser(policy: RateLimitPolicy, userId: string): Promise<boolean> {
  return (await getLimiter().consume(policy, `user:${userId}`)).allowed;
}
