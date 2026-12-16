import { describe, expect, it } from "vitest";
import { createTokenBucketLimiter } from "./rate-limit";

const policy = { name: "t", capacity: 3, refillPerSec: 1 };

describe("token bucket limiter", () => {
  it("allows a burst up to capacity then blocks with a retry hint", async () => {
    const t = 0;
    const l = createTokenBucketLimiter({ now: () => t });
    for (let i = 0; i < 3; i++) expect((await l.consume(policy, "a")).allowed).toBe(true);
    const blocked = await l.consume(policy, "a");
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBe(1);
  });

  it("refills over time but never above capacity", async () => {
    let t = 0;
    const l = createTokenBucketLimiter({ now: () => t });
    for (let i = 0; i < 3; i++) await l.consume(policy, "a");
    t += 2000;
    expect((await l.consume(policy, "a")).allowed).toBe(true);
    expect((await l.consume(policy, "a")).allowed).toBe(true);
    expect((await l.consume(policy, "a")).allowed).toBe(false);
    t += 1_000_000;
    const r = await l.consume(policy, "a");
    expect(r.remaining).toBe(2); // capped at capacity 3, minus this call
  });

  it("isolates keys and policy names", async () => {
    const l = createTokenBucketLimiter({ now: () => 0 });
    for (let i = 0; i < 3; i++) await l.consume(policy, "a");
    expect((await l.consume(policy, "a")).allowed).toBe(false);
    expect((await l.consume(policy, "b")).allowed).toBe(true);
    expect((await l.consume({ ...policy, name: "other" }, "a")).allowed).toBe(true);
  });

  it("supports weighted cost and bounds memory", async () => {
    const l = createTokenBucketLimiter({ now: () => 0, maxKeys: 10 });
    expect((await l.consume(policy, "x", 4)).allowed).toBe(false);
    expect((await l.consume(policy, "x", 3)).allowed).toBe(true);
    for (let i = 0; i < 100; i++) await l.consume(policy, `k${i}`);
    // still functional after eviction pressure
    expect((await l.consume(policy, "fresh")).allowed).toBe(true);
  });
});
