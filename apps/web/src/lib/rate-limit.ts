// Rate limiting primitives. Pure (no Next/server imports) so it is unit-testable.
//
// LIMITATION: the bundled implementation keeps state in process memory. On multi-instance or
// serverless hosting each instance has its own buckets (limits are per process and reset on
// restart/cold start). Implement `RateLimiter` against Redis/Upstash and return it from
// `getLimiter()` in server/rate-limit.ts for a shared, durable limit.

export interface RateLimitPolicy {
  /** Namespace so different actions have independent buckets for the same key. */
  name: string;
  /** Maximum burst (bucket size, in tokens). */
  capacity: number;
  /** Sustained refill rate, tokens per second. */
  refillPerSec: number;
}

export interface RateLimitResult {
  allowed: boolean;
  /** Tokens left after this call (floored). */
  remaining: number;
  /** Seconds until one token is available (0 when allowed). */
  retryAfterSec: number;
}

export interface RateLimiter {
  /** Takes `cost` tokens from the bucket for (policy, key). May be async to allow remote stores. */
  consume(policy: RateLimitPolicy, key: string, cost?: number): Promise<RateLimitResult>;
}

interface Bucket {
  tokens: number;
  updatedAt: number;
}

export function createTokenBucketLimiter(opts: { now?: () => number; maxKeys?: number } = {}): RateLimiter {
  const now = opts.now ?? Date.now;
  const maxKeys = opts.maxKeys ?? 50_000;
  const buckets = new Map<string, Bucket>();

  function sweep(t: number) {
    // Drop buckets that have fully refilled (equivalent to absent), then oldest if still too big.
    for (const [k, b] of buckets) {
      const [, , capStr, rateStr] = k.split("\u0000");
      const cap = Number(capStr);
      const rate = Number(rateStr);
      if (b.tokens + ((t - b.updatedAt) / 1000) * rate >= cap) buckets.delete(k);
    }
    while (buckets.size > maxKeys) {
      const oldest = buckets.keys().next().value;
      if (oldest === undefined) break;
      buckets.delete(oldest);
    }
  }

  return {
    async consume(policy, key, cost = 1) {
      const t = now();
      const id = ["rl", `${policy.name}:${key}`, policy.capacity, policy.refillPerSec].join("\u0000");
      if (buckets.size >= maxKeys) sweep(t);
      const b = buckets.get(id) ?? { tokens: policy.capacity, updatedAt: t };
      const elapsed = Math.max(0, t - b.updatedAt) / 1000;
      b.tokens = Math.min(policy.capacity, b.tokens + elapsed * policy.refillPerSec);
      b.updatedAt = t;
      // Re-insert so Map order approximates least-recently-used.
      buckets.delete(id);
      buckets.set(id, b);
      if (b.tokens >= cost) {
        b.tokens -= cost;
        return { allowed: true, remaining: Math.floor(b.tokens), retryAfterSec: 0 };
      }
      const missing = cost - b.tokens;
      return { allowed: false, remaining: 0, retryAfterSec: Math.ceil(missing / policy.refillPerSec) };
    },
  };
}
