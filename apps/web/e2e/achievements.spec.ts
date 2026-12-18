import { expect, test } from "@playwright/test";
import { test as playerTest } from "./helpers";

async function signUp(page: import("@playwright/test").Page, label: string) {
  const name = `${label}_${Date.now().toString(36)}`.slice(0, 20);
  await page.goto("/sign-up");
  await page.getByLabel("Display name").fill(name);
  await page.getByLabel("Email").fill(`${name.toLowerCase()}@e2e.test`);
  await page.getByLabel("Password").fill("password123");
  await page.getByLabel("I am 18 or older").check();
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("status", { name: /^Balance:/ })).toBeVisible();
  return name;
}

test("achievements page: earn Founder, pin it, see it on the profile showcase", async ({ page }) => {
  const name = await signUp(page, "Showcase");
  await page.goto("/groups");
  await page.getByLabel("Group name").fill(`Showcase Crew ${Date.now().toString(36)}`);
  await page.getByRole("button", { name: "Create group" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  await page.goto("/me");
  await page.getByTestId("achievements-link").click();
  await expect(page).toHaveURL(/\/me\/achievements$/);
  await expect(page.getByRole("heading", { level: 1, name: "Achievements" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Categories" }).getByRole("link")).toHaveCount(6);

  // Locked ones are greyed with a how-to hint and show rarity.
  const locked = page.locator('[data-achievement="first_win"]');
  await expect(locked).toHaveAttribute("data-testid", "ach-locked");
  await expect(locked).toContainText("How: Win a bet.");
  await expect(locked.getByTestId("ach-rarity")).toContainText(/% of players|No data yet/);

  // Founder (bronze) is earned and pays 50 XP; pin it.
  const founder = page.locator('[data-achievement="founder"]');
  await expect(founder).toHaveAttribute("data-testid", "ach-earned");
  await founder.getByTestId("pin").click();
  await expect(page.getByTestId("pin-status")).toHaveText("Pinned to your profile.");
  await expect(page.locator('[data-achievement="founder"]').getByTestId("unpin")).toBeVisible();
  await expect(page.getByTestId("ach-summary")).toContainText("1 of 3 pinned");

  await page.getByRole("navigation", { name: "Categories" }).getByRole("link", { name: /^Social/ }).click();
  await expect(page).toHaveURL(/cat=Social/);
  await expect(page.locator('[data-achievement="founder"]')).toBeVisible();
  await expect(page.locator('[data-achievement="first_win"]')).toHaveCount(0);

  await page.goto(`/u/${encodeURIComponent(name)}`);
  const item = page.getByTestId("showcase-item");
  await expect(item).toHaveCount(1);
  await expect(item).toContainText("Founder");
  await expect(item).toContainText(/% of players|No data yet/);
});

playerTest("the XP leaderboard tab renders with its explainer and no sport scopes", async ({ player }) => {
  const page = await player("SharpShooter22");
  await page.goto("/leaderboard");
  await page.getByRole("navigation", { name: "Metric" }).getByRole("link", { name: "XP" }).click();
  await expect(page).toHaveURL(/metric=xp/);
  await expect(page.getByRole("table", { name: /XP leaderboard/ }).first()).toBeVisible();
  await expect(page.getByRole("complementary", { name: "How this board works" })).toContainText("XP boards reward activity; coin boards decide prizes");
  const period = page.getByRole("navigation", { name: "Period" });
  await expect(period.getByRole("link", { name: "All time" })).toBeVisible();
  await expect(period.getByRole("link", { name: "Year" })).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Scope" }).getByRole("link", { name: "NBA" })).toHaveCount(0);
  await period.getByRole("link", { name: "All time" }).click();
  await expect(page).toHaveURL(/period=all/);
  await expect(page.getByRole("table", { name: /XP leaderboard/ }).first()).toBeVisible();

  // The Profit hub says when the season ends; the podium is not repeated in the desktop table.
  await page.goto("/leaderboard");
  await expect(page.getByTestId("season-ends")).toContainText(/Season ends in \d+ days?/);
});
