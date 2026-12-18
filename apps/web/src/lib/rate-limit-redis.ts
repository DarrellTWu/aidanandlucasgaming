// Redis-backed token bucket. Pure (no Next/server imports); the client is a minimal structural
// type so tests can inject a fake and `@upstash/redis` satisfies it directly.
//
// Semantics match `createTokenBucketLimiter` exactly (capacity, fractional refillPerSec, cost,
// remaining floored, retryAfterSec = ceil(missing / refill)). The whole read-refill-take-write
// cycle runs in ONE Lua script, so it is atomic across instances.
//
// Clock: we use Redis TIME inside the script, not the caller's Date.now(). Serverless instances
// have skewed clocks and one shared bucket must have one time source. (`now` can override this,
// for deterministic tests only.)
//
// Retune safety: capacity and refill rate are stored in the hash; if they differ from the policy
// being applied, the bucket is treated as fresh (same as the in-memory limiter, whose bucket id
// includes capacity and rate).

import type { RateLimitPolicy, RateLimiter } from "./rate-limit";

export interface RedisEvalClient {
  eval(script: string, keys: string[], args: string[]): Promise<unknown>;
}

// KEYS[1] = bucket hash. ARGV: capacity, refillPerSec, cost, nowMs ("" => use Redis TIME).
// Returns { allowed(0|1), remaining, retryAfterSec }.
export const TOKEN_BUCKET_LUA = `
local key = KEYS[1]
local cap = tonumber(ARGV[1])
local rate = tonumber(ARGV[2])
local cost = tonumber(ARGV[3])
local now
if ARGV[4] ~= '' then
  now = tonumber(ARGV[4])
else
  local t = redis.call('TIME')
  now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
end
local h = redis.call('HMGET', key, 'tokens', 'ts', 'cap', 'rate')
local tokens = tonumber(h[1])
local ts = tonumber(h[2])
if tokens == nil or ts == nil or h[3] ~= ARGV[1] or h[4] ~= ARGV[2] then
  tokens = cap
  ts = now
end
local elapsed = math.max(0, now - ts) / 1000
tokens = math.min(cap, tokens + elapsed * rate)
local allowed = 0
local remaining = 0
local retry = 0
if tokens >= cost then
  tokens = tokens - cost
  allowed = 1
  remaining = math.floor(tokens)
else
  retry = math.ceil((cost - tokens) / rate)
end
redis.call('HSET', key, 'tokens', string.format('%.17g', tokens), 'ts', string.format('%d', now), 'cap', ARGV[1], 'rate', ARGV[2])
-- Idle keys vanish once the bucket would be full again (plus 1s margin).
local ttl = math.ceil((cap - tokens) / rate * 1000) + 1000
redis.call('PEXPIRE', key, ttl)
return { allowed, remaining, retry }
`;

export function createRedisTokenBucketLimiter(opts: {
  redis: RedisEvalClient;
  prefix: string;
  /** Override the clock (ms). Tests only; production uses Redis TIME. */
  now?: () => number;
}): RateLimiter {
  const { redis, prefix, now } = opts;
  return {
    async consume(policy: RateLimitPolicy, key: string, cost = 1) {
      const res = (await redis.eval(
        TOKEN_BUCKET_LUA,
        [`${prefix}:rl:${policy.name}:${key}`],
        [String(policy.capacity), String(policy.refillPerSec), String(cost), now ? String(now()) : ""],
      )) as [number, number, number];
      const [allowed = 0, remaining = 0, retryAfterSec = 0] = res.map(Number);
      return allowed === 1
        ? { allowed: true, remaining, retryAfterSec: 0 }
        : { allowed: false, remaining: 0, retryAfterSec };
    },
  };
}

/**
 * Wraps a primary limiter with a fallback used when the primary throws. Fail OPEN: rate limits
 * must not take the site down if the shared store is unreachable.
 */
export function withFallback(primary: RateLimiter, fallback: RateLimiter, onError: (e: unknown) => void): RateLimiter {
  return {
    async consume(policy, key, cost) {
      try {
        return await primary.consume(policy, key, cost);
      } catch (e) {
        onError(e);
        return fallback.consume(policy, key, cost);
      }
    },
  };
}

/** Picks Redis (when URL+token are configured) or the in-memory limiter. */
export function limiterFromEnv(
  env: Record<string, string | undefined>,
  deps: { memory: RateLimiter; createRedis: (url: string, token: string) => RedisEvalClient; onError: (e: unknown) => void },
): RateLimiter {
  const url = env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL;
  const token = env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN;
  if (!url || !token) return deps.memory;
  // Prefix lets staging and prod share one Upstash database without sharing buckets.
  const prefix = env.RATE_LIMIT_PREFIX || `alg-${env.VERCEL_ENV ?? env.NODE_ENV}`;
  return withFallback(createRedisTokenBucketLimiter({ redis: deps.createRedis(url, token), prefix }), deps.memory, deps.onError);
}
