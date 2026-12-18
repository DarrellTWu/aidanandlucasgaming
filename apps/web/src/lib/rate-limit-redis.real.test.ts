// Runs the Lua script against a real Redis. Opt-in: REDIS_TEST_URL=redis://127.0.0.1:6379 pnpm test
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient } from "redis";
import { createRedisTokenBucketLimiter } from "./rate-limit-redis";

const url = process.env.REDIS_TEST_URL;
const policy = { name: "t", capacity: 3, refillPerSec: 1 };

describe.skipIf(!url)("redis token bucket (real Redis)", () => {
  const client = createClient({ url });
  let t = 1_000_000;
  const prefix = `test-${process.pid}-${Date.now()}`;
  const limiter = createRedisTokenBucketLimiter({
    prefix,
    now: () => t,
    redis: { eval: (script, keys, args) => client.eval(script, { keys, arguments: args }) },
  });
  beforeAll(() => client.connect());
  afterAll(async () => {
    await client.quit();
  });

  it("bursts, blocks with retryAfter, refills, caps at capacity", async () => {
    for (let i = 0; i < 3; i++) expect((await limiter.consume(policy, "a")).allowed).toBe(true);
    const blocked = await limiter.consume(policy, "a");
    expect(blocked).toEqual({ allowed: false, remaining: 0, retryAfterSec: 1 });
    t += 2000;
    const r = await limiter.consume(policy, "a");
    expect(r).toEqual({ allowed: true, remaining: 1, retryAfterSec: 0 });
    t += 1_000_000;
    expect((await limiter.consume(policy, "a")).remaining).toBe(2); // capped at 3, minus 1
  });

  it("supports cost > 1 and fractional refill", async () => {
    const slow = { name: "slow", capacity: 5, refillPerSec: 5 / 3600 };
    expect((await limiter.consume(slow, "b", 4)).remaining).toBe(1);
    const denied = await limiter.consume(slow, "b", 3);
    expect(denied.allowed).toBe(false);
    expect(denied.retryAfterSec).toBe(Math.ceil((3 - 1) / (5 / 3600)));
  });

  it("keys are independent and a retune starts a fresh bucket", async () => {
    for (let i = 0; i < 3; i++) await limiter.consume(policy, "c");
    expect((await limiter.consume(policy, "d")).allowed).toBe(true);
    expect((await limiter.consume({ ...policy, capacity: 10 }, "c")).remaining).toBe(9);
  });

  it("sets a TTL so idle keys expire", async () => {
    await limiter.consume(policy, "e");
    const ttl = await client.pTTL(`${prefix}:rl:t:e`);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(3000); // ~2s to refill + 1s margin
  });

  it("uses Redis TIME when no clock override is given", async () => {
    const real = createRedisTokenBucketLimiter({
      prefix,
      redis: { eval: (script, keys, args) => client.eval(script, { keys, arguments: args }) },
    });
    expect((await real.consume(policy, "f")).remaining).toBe(2);
    expect((await real.consume(policy, "f")).remaining).toBe(1);
  });
});
