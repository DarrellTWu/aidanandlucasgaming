import { test as base, expect, type Page } from "@playwright/test";

export { expect };

/**
 * Sign-up is rate limited per client IP (5 burst). The limiter keys on the right-most x-forwarded-for
 * entry, so against a local server each test pretends to be a different client. Behind a real proxy
 * (staging) the edge appends the true IP, so this header has no effect there.
 */
export const test = base.extend<{ fakeClientIp: void }>({
  fakeClientIp: [
    async ({ context }, use) => {
      const ip = `10.${rand(255)}.${rand(255)}.${1 + rand(253)}`;
      await context.setExtraHTTPHeaders({ "x-forwarded-for": ip });
      await use();
    },
    { auto: true },
  ],
});

function rand(n: number) {
  return Math.floor(Math.random() * n);
}

export const PASSWORD = "e2e-password-123";

export interface TestUser {
  name: string;
  email: string;
}

/** Unique per run so tests are safe against a shared staging database. */
export function newUser(tag: string): TestUser {
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const name = `e2e_${tag}_${id}`.slice(0, 20);
  return { name, email: `${name.toLowerCase()}@e2e.invalid` };
}

export const balance = (page: Page) => page.getByRole("status", { name: /^Balance: .* coins$/ });

export async function signUp(page: Page, user: TestUser) {
  await page.goto("/sign-up");
  await page.getByLabel("Display name").fill(user.name);
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByLabel("I am 18 or older").check();
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(balance(page)).toBeVisible({ timeout: 30_000 });
}

/** Add the first n distinct-game odds buttons from the Board to the slip. */
export async function pickFromBoard(page: Page, n: number) {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const odds = page.locator("button[aria-pressed][aria-label*=' at ']");
  await expect(odds.first()).toBeVisible({ timeout: 30_000 });
  // First moneyline-ish button of each of the first n games (different games avoid same-game conflicts).
  const labels = await odds.evaluateAll((els) => els.map((e) => e.getAttribute("aria-label") ?? ""));
  const seen = new Set<string>();
  const chosen: string[] = [];
  for (const l of labels) {
    const game = l.split(":")[0] ?? l;
    if (seen.has(game)) continue;
    seen.add(game);
    chosen.push(l);
    if (chosen.length === n) break;
  }
  expect(chosen).toHaveLength(n);
  for (const l of chosen) await page.getByRole("button", { name: l, exact: true }).click();
}
