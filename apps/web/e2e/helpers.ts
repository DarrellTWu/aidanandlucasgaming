import { expect, test as base, type Browser, type BrowserContext, type Page } from "@playwright/test";

export const PASSWORD = "password123";
export const emailFor = (name: string) => `${name.toLowerCase()}@seed.test`;

/** Logged-in storage state per demo player, so each player signs in through the UI only once per worker. */
const states = new Map<string, Awaited<ReturnType<BrowserContext["storageState"]>>>();

export async function signIn(page: Page, name: string): Promise<void> {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(emailFor(name));
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("status", { name: /^Balance:/ })).toBeVisible();
}

export async function playerContext(
  browser: Browser,
  name: string,
  opts: { viewport?: { width: number; height: number } } = {},
): Promise<{ context: BrowserContext; page: Page }> {
  const cached = states.get(name);
  // Each player gets its own client IP, so the per-IP sign-in limits (8 burst, 5/min) never trip across players.
  const context = await browser.newContext({
    baseURL: baseURL(),
    storageState: cached,
    viewport: opts.viewport,
    extraHTTPHeaders: { "x-forwarded-for": fakeIp(name) },
  });
  const page = await context.newPage();
  if (!cached) {
    await signIn(page, name);
    states.set(name, await context.storageState());
  }
  return { context, page };
}

function fakeIp(name: string): string {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 65000;
  return `10.${(h >> 8) & 255}.${h & 255}.1`;
}

function baseURL(): string {
  return `http://localhost:${process.env.E2E_PORT ?? "3100"}`;
}

/** Test with a `player(name)` fixture that opens a signed-in browser context (closed after the test). */
export const test = base.extend<{
  player: (name: string, opts?: { viewport?: { width: number; height: number } }) => Promise<Page>;
}>({
  player: async ({ browser }, provide) => {
    const contexts: BrowserContext[] = [];
    await provide(async (name, opts) => {
      const { context, page } = await playerContext(browser, name, opts);
      contexts.push(context);
      return page;
    });
    await Promise.all(contexts.map((c) => c.close()));
  },
});
export { expect };

const coinsOf = (text: string | null) => Number((text ?? "").replace(/[^0-9]/g, ""));

/** Season balance from the header pill. */
export async function balance(page: Page): Promise<number> {
  return coinsOf(await page.getByRole("status", { name: /^Balance:/ }).getAttribute("aria-label"));
}

/** The nth game card on the board (0-based). */
/**
 * Upcoming game card n on the Board. Live games also render as articles (labelled "Live: …") above the
 * upcoming list from about 7 PM New York time, and their odds buttons place live bets rather than filling the
 * slip, so they are skipped: otherwise these specs fail only in the evening (audit W-18).
 */
export const game = (page: Page, n: number) =>
  page.getByRole("article").and(page.locator(':not([aria-label^="Live:"])')).nth(n);

/** Tap a market's first button in game n. `market` is the accessible-name fragment, e.g. "Moneyline". */
export async function pick(page: Page, n: number, market: string, side = 0): Promise<void> {
  const btn = game(page, n).getByRole("button", { name: new RegExp(`: ${market} `) }).nth(side);
  await btn.click();
  await expect(btn).toHaveAttribute("aria-pressed", "true");
}

export const slip = (page: Page) => page.getByRole("region", { name: "Bet slip" });

export async function setStake(page: Page, stake: number): Promise<void> {
  await slip(page).getByLabel(/^Stake/).fill(String(stake));
}
