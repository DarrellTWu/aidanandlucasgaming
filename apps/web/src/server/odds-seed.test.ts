import { describe, expect, it } from "vitest";
import { DEV_ODDS_SEED, MIN_ODDS_SEED_LENGTH, resolveOddsSeed } from "./odds-seed";

const strong = "f3b9c1d2e4a5968778695a4b3c2d1e0f0a1b2c3d4e5f60718293a4b5c6d7e8f9";

describe("resolveOddsSeed", () => {
  it("falls back to the dev seed outside production and accepts any value there", () => {
    expect(resolveOddsSeed({ NODE_ENV: "development" })).toBe(DEV_ODDS_SEED);
    expect(resolveOddsSeed({ NODE_ENV: "test", ODDS_SEED: "" })).toBe(DEV_ODDS_SEED);
    expect(resolveOddsSeed({ NODE_ENV: "test", ODDS_SEED: "alpha" })).toBe("alpha");
    expect(resolveOddsSeed({ VERCEL_ENV: "preview", ODDS_SEED: "short" })).toBe("short");
  });

  it.each([
    ["NODE_ENV", { NODE_ENV: "production" }],
    ["VERCEL_ENV", { NODE_ENV: "development", VERCEL_ENV: "production" }],
  ])("refuses a missing, public or short seed in production (%s)", (_, env) => {
    expect(() => resolveOddsSeed({ ...env })).toThrow(/not set/);
    expect(() => resolveOddsSeed({ ...env, ODDS_SEED: "  " })).toThrow(/not set/);
    expect(() => resolveOddsSeed({ ...env, ODDS_SEED: "alpha" })).toThrow(/publicly known/);
    expect(() => resolveOddsSeed({ ...env, ODDS_SEED: "TEST" })).toThrow(/publicly known/);
    expect(() => resolveOddsSeed({ ...env, ODDS_SEED: "x".repeat(MIN_ODDS_SEED_LENGTH - 1) })).toThrow(/shorter than 32/);
    expect(resolveOddsSeed({ ...env, ODDS_SEED: "x".repeat(MIN_ODDS_SEED_LENGTH) })).toBe("x".repeat(MIN_ODDS_SEED_LENGTH));
    expect(resolveOddsSeed({ ...env, ODDS_SEED: strong })).toBe(strong);
  });

  it("never echoes the seed in its error", () => {
    const secretish = "my-own-seed";
    expect(() => resolveOddsSeed({ NODE_ENV: "production", ODDS_SEED: secretish })).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining(secretish) }),
    );
  });
});
