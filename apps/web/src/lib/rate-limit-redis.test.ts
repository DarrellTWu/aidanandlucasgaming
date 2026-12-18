import { describe, expect, it, vi } from "vitest";
import { createTokenBucketLimiter } from "./rate-limit";
import { createRedisTokenBucketLimiter, limiterFromEnv, type RedisEvalClient } from "./rate-limit-redis";

const policy = { name: "t", capacity: 3, refillPerSec: 1 };

function fake(reply: unknown): RedisEvalClient & { calls: { keys: string[]; args: string[] }[] } {
  const calls: { keys: string[]; args: string[] }[] = [];
  return {
    calls,
    async eval(_s, keys, args) {
      calls.push({ keys, args });
      if (reply instanceof Error) throw reply;
      return reply;
    },
  };
}

describe("redis limiter wiring", () => {
  it("prefixes keys and passes policy args", async () => {
    const r = fake([1, 2, 0]);
    const l = createRedisTokenBucketLimiter({ redis: r, prefix: "p" });
    expect(await l.consume(policy, "ip:1", 2)).toEqual({ allowed: true, remaining: 2, retryAfterSec: 0 });
    expect(r.calls[0]).toEqual({ keys: ["p:rl:t:ip:1"], args: ["3", "1", "2", ""] });
  });
  it("maps a denial", async () => {
    const l = createRedisTokenBucketLimiter({ redis: fake([0, 0, 7]), prefix: "p" });
    expect(await l.consume(policy, "a")).toEqual({ allowed: false, remaining: 0, retryAfterSec: 7 });
  });
});

describe("limiterFromEnv", () => {
  const mk = (env: Record<string, string>, redis: RedisEvalClient) => {
    const memory = createTokenBucketLimiter();
    const createRedis = vi.fn(() => redis);
    const onError = vi.fn();
    return { l: limiterFromEnv(env, { memory, createRedis, onError }), memory, createRedis, onError };
  };
  it("uses memory without config", () => {
    const { l, memory, createRedis } = mk({}, fake([1, 0, 0]));
    expect(l).toBe(memory);
    expect(createRedis).not.toHaveBeenCalled();
  });
  it("accepts KV_* names and derives the prefix", async () => {
    const r = fake([1, 0, 0]);
    const { l, createRedis } = mk({ KV_REST_API_URL: "u", KV_REST_API_TOKEN: "t", VERCEL_ENV: "preview", NODE_ENV: "production" }, r);
    expect(createRedis).toHaveBeenCalledWith("u", "t");
    await l.consume(policy, "a");
    expect(r.calls[0]?.keys[0]).toBe("alg-preview:rl:t:a");
  });
  it("RATE_LIMIT_PREFIX wins; NODE_ENV fallback", async () => {
    const r = fake([1, 0, 0]);
    await mk({ UPSTASH_REDIS_REST_URL: "u", UPSTASH_REDIS_REST_TOKEN: "t", RATE_LIMIT_PREFIX: "x" }, r).l.consume(policy, "a");
    await mk({ UPSTASH_REDIS_REST_URL: "u", UPSTASH_REDIS_REST_TOKEN: "t", NODE_ENV: "production" }, r).l.consume(policy, "a");
    expect(r.calls.map((c) => c.keys[0])).toEqual(["x:rl:t:a", "alg-production:rl:t:a"]);
  });
  it("fails open to memory on Redis errors and logs", async () => {
    const { l, onError } = mk({ UPSTASH_REDIS_REST_URL: "u", UPSTASH_REDIS_REST_TOKEN: "t" }, fake(new Error("down")));
    for (let i = 0; i < 3; i++) expect((await l.consume(policy, "a")).allowed).toBe(true);
    expect((await l.consume(policy, "a")).allowed).toBe(false); // memory still enforces
    expect(onError).toHaveBeenCalledTimes(4);
  });
});
