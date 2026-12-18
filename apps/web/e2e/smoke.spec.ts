import { CRON_SECRET } from "../playwright.config";
import { PASSWORD, balance, expect, test, newUser, pickFromBoard, signUp } from "./smoke-helpers";

// Staging-safe smoke suite: signs up fresh e2e_* players and needs no seed, so it can run against a deployed
// preview (E2E_BASE_URL). Against the local seeded harness, the tests the full suite already covers are skipped
// (set E2E_SMOKE_ALL=1 to run them anyway); only the unique ones (cron tick auth) run there.
const coveredByFullSuite = !process.env.E2E_BASE_URL && !process.env.E2E_SMOKE_ALL;
const dup = () => test.skip(coveredByFullSuite, "covered by the full e2e suite");

test("sign-up with 18+ attestation signs the player in", async ({ page }) => {
  dup();
  const u = newUser("signup");
  await page.goto("/sign-up");
  await page.getByLabel("Display name").fill(u.name);
  await page.getByLabel("Email").fill(u.email);
  await page.getByLabel("Password").fill(PASSWORD);
  // The attestation is required: the form must not submit without it.
  expect(await page.getByLabel("I am 18 or older").getAttribute("required")).not.toBeNull();
  await page.getByLabel("I am 18 or older").check();
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(balance(page)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
});

test("sign out then sign in again", async ({ page }) => {
  dup();
  const u = newUser("auth");
  await signUp(page, u);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
  await expect(balance(page)).toHaveCount(0);

  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(u.email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(balance(page)).toBeVisible({ timeout: 30_000 });
});

test("single bet from the Board shows up in My Bets", async ({ page }) => {
  dup();
  await signUp(page, newUser("single"));
  await pickFromBoard(page, 1);
  const slip = page.getByRole("region", { name: "Bet slip" }).or(page.locator("section[aria-labelledby='slip-title']")).first();
  await slip.getByLabel("Stake").fill("100");
  await slip.getByRole("button", { name: "Place bet" }).click();
  await page.goto("/bets");
  await expect(page.getByRole("tab", { name: "Open (1)" })).toBeVisible({ timeout: 15_000 });
});

test("two-leg parlay", async ({ page }) => {
  dup();
  await signUp(page, newUser("parlay"));
  await pickFromBoard(page, 2);
  const slip = page.locator("section[aria-labelledby='slip-title']").first();
  await expect(slip.getByTestId("slip-multiplier")).toBeVisible();
  await slip.getByLabel("Stake").fill("100");
  await slip.getByRole("button", { name: "Lock in parlay" }).click();
  await page.goto("/bets");
  await expect(page.getByRole("tab", { name: "Open (1)" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/parlay/i).first()).toBeVisible();
});

test("leaderboards load and a parameter switch works", async ({ page }) => {
  dup();
  await page.goto("/leaderboard");
  await expect(page.getByRole("heading", { level: 1, name: "Leaderboards" })).toBeVisible();
  const metric = page.getByRole("navigation", { name: "Metric" });
  const links = metric.getByRole("link");
  const target = metric.locator("a:not([aria-current='page'])").first();
  const label = (await target.textContent())!.trim();
  await target.click();
  await expect(page).toHaveURL(/metric=/);
  await expect(metric.getByRole("link", { name: label })).toHaveAttribute("aria-current", "page");
  expect(await links.count()).toBeGreaterThan(1);
  await page.getByRole("navigation", { name: "Period" }).locator("a:not([aria-current='page'])").first().click();
  await expect(page).toHaveURL(/period=/);
});

test("healthy play: a break blocks bet placement", async ({ page }) => {
  dup();
  await signUp(page, newUser("break"));
  await page.goto("/me");
  await page.getByRole("button", { name: "Break for 24 hours" }).click();
  await expect(page.getByTestId("break-active")).toBeVisible({ timeout: 15_000 });

  await pickFromBoard(page, 1);
  const slip = page.locator("section[aria-labelledby='slip-title']").first();
  await slip.getByLabel("Stake").fill("100");
  await slip.getByRole("button", { name: "Place bet" }).click();
  await expect(slip.getByText(/break/i).first()).toBeVisible({ timeout: 15_000 });
  await page.goto("/bets");
  await expect(page.getByRole("tab", { name: "Open (0)" })).toBeVisible();
});

test.describe("mobile", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("five-destination bottom nav works", async ({ page }) => {
    dup();
    await signUp(page, newUser("mobile"));
    // Other pages also have a nav labelled "Sections"; the tab bar is the one with the Leaders link.
    const nav = page.getByRole("navigation", { name: "Sections" }).filter({ has: page.getByRole("link", { name: "Leaders" }) });
    await expect(nav.getByRole("link")).toHaveCount(5);
    const dests: [string, RegExp][] = [
      ["Play", /\/play$/],
      ["Leaders", /\/leaderboard$/],
      ["Social", /\/social$/],
      ["Me", /\/me$/],
      ["Board", /\/$/],
    ];
    for (const [name, url] of dests) {
      await nav.getByRole("link", { name }).click();
      await expect(page).toHaveURL(url);
      await expect(nav.getByRole("link", { name })).toHaveAttribute("aria-current", "page");
    }
  });
});

test("cron tick requires the bearer secret", async ({ request }) => {
  const res = await request.get("/api/cron/tick", { headers: { Authorization: `Bearer ${CRON_SECRET}` } });
  expect(res.status()).toBe(200);
  // `ran` is false when another instance holds the tick lease, which is fine.
  expect(await res.json()).toMatchObject({ ok: true, ran: expect.any(Boolean) });
  const bad = await request.get("/api/cron/tick", { headers: { Authorization: "Bearer wrong" } });
  expect(bad.status()).toBe(401);
});
