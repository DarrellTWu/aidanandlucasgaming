import { expect, test } from "./helpers";

const PNG = /^image\/png/;

/** First settled bet id on a player's public profile. */
async function firstBetId(page: import("@playwright/test").Page, name: string): Promise<string> {
  await page.goto(`/u/${name}`);
  // Bet cards carry their id in the Share button's path (not an anchor), so read it from the page payload.
  const m = (await page.content()).match(/\/bet\/([0-9a-f]{8}-[0-9a-f-]{27})/);
  expect(m, "a settled bet on the profile").not.toBeNull();
  return m![1]!;
}

test("share button on a settled bet copies a link with my ref", async ({ player }) => {
  const page = await player("SharpShooter22");
  const id = await firstBetId(page, "SharpShooter22");
  await page.addInitScript(() => {
    // Force the clipboard fallback (no Web Share API) and capture what is copied.
    Object.defineProperty(navigator, "share", { value: undefined, configurable: true });
    (window as unknown as { __copied: string }).__copied = "";
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t: string) => { (window as unknown as { __copied: string }).__copied = t; } }, configurable: true });
  });
  await page.goto(`/bet/${id}`);
  await page.getByTestId("share-button").first().click();
  await expect(page.getByTestId("share-toast")).toContainText("Link copied");
  const copied = await page.evaluate(() => (window as unknown as { __copied: string }).__copied);
  expect(copied).toContain(`/bet/${id}`);
  expect(copied).toContain("ref=SharpShooter22");
});

test("share cards render as PNG and pages carry large-card metadata", async ({ request, page }) => {
  const id = await firstBetId(page, "SharpShooter22");
  for (const path of [`/og/bet/${id}`, "/og/profile/SharpShooter22", "/og/achievement/SharpShooter22/level_10", "/og/recap/SharpShooter22/2026-12", "/og/leaderboard"]) {
    const res = await request.get(path);
    expect(res.status(), path).toBe(200);
    expect(res.headers()["content-type"], path).toMatch(PNG);
    expect((await res.body()).length, path).toBeGreaterThan(5000);
  }
  await page.goto(`/bet/${id}`);
  await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute("content", "summary_large_image");
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", new RegExp(`^http://localhost:\\d+/og/bet/${id}$`));
  await page.goto("/u/SharpShooter22/achievements/level_10");
  await expect(page.getByTestId("achievement-rarity")).toContainText("of players have this");
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", /\/og\/achievement\/SharpShooter22\/level_10$/);
});

test("achievement page for an unearned badge is a 404 and its card is generic", async ({ page, request }) => {
  const res = await page.goto("/u/SharpShooter22/achievements/not_a_badge");
  expect(res?.status()).toBe(404);
  const og = await request.get("/og/achievement/SharpShooter22/not_a_badge");
  expect(og.status()).toBe(200);
  expect(og.headers()["content-type"]).toMatch(PNG);
});

test("a share link's ?ref is credited when the visitor signs up", async ({ browser, player }) => {
  const owner = await player("SharpShooter22");
  const id = await firstBetId(owner, "SharpShooter22");
  await owner.goto("/u/SharpShooter22");
  const before = Number(await owner.getByText(/Friends you've brought in/).locator("strong").innerText());

  const ctx = await browser.newContext({ baseURL: `http://localhost:${process.env.E2E_PORT ?? "3100"}`, extraHTTPHeaders: { "x-forwarded-for": "10.77.1.1" } });
  const visitor = await ctx.newPage();
  await visitor.goto(`/bet/${id}?ref=SharpShooter22`);
  await expect(async () => {
    expect((await ctx.cookies()).some((c) => c.name === "alg_ref")).toBe(true);
  }).toPass();
  const name = `Ref_${Date.now().toString(36)}`.slice(0, 20);
  await visitor.goto("/sign-up");
  await visitor.getByLabel("Display name").fill(name);
  await visitor.getByLabel("Email").fill(`${name.toLowerCase()}@e2e.test`);
  await visitor.getByLabel("Password").fill("password123");
  await visitor.getByLabel("I am 18 or older").check();
  await visitor.getByRole("button", { name: "Create account" }).click();
  await expect(visitor).toHaveURL(/\/welcome$/);
  await ctx.close();

  await owner.goto("/u/SharpShooter22");
  await expect(owner.getByText(/Friends you've brought in/).locator("strong")).toHaveText(String(before + 1));
});
