import { expect, test } from "@playwright/test";
import { pick } from "./helpers";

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

test("a new player picks teams, earns XP, levels up and equips a cosmetic", async ({ page }) => {
  await signUp(page, "XpRook");
  await expect(page).toHaveURL(/\/welcome$/);
  await expect(page.getByTestId("rookie-quests")).toContainText("Pick your teams");
  const bar = page.getByTestId("xp-bar");
  await expect(page.getByTestId("xp-level")).toHaveText("1");
  await expect(page.getByTestId("xp-text")).toHaveText("0 / 100 XP");

  await page.goto("/me/teams");
  await page.getByRole("radio", { name: /Stardust Comets/ }).check({ force: true });
  await page.getByRole("radio", { name: /Harbor City Riptide/ }).check({ force: true });
  await page.getByTestId("save-teams").click();
  await expect(page.getByTestId("teams-saved")).toBeVisible();

  // Pick your teams pays 100 XP: level 2, with the level-up sheet offering Equip.
  await expect(page.getByTestId("xp-level")).toHaveText("2");
  await expect(page.getByTestId("xp-text")).toHaveText("0 / 150 XP");
  await expect(page.getByTestId("level-up-sheet")).toContainText("You reached level 2");
  await expect(page.getByTestId("level-up-sheet").getByRole("link", { name: "Equip" })).toBeVisible();
  await expect(bar).toHaveAttribute("aria-label", /Level 2/);

  // The sheet only shows once.
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Today's matchups" })).toBeVisible();
  await expect(page.getByTestId("level-up-sheet")).toHaveCount(0);
  await expect(page.getByTestId("rookie-quests").getByLabel("1 of 7 quests done")).toBeVisible();

  // The Locker: starter avatars are free, Arcade ones show their level, and equipping works.
  await page.goto("/me/locker");
  await expect(page.locator('[data-item="avatar:crown"]')).toBeDisabled();
  await expect(page.locator('[data-item="avatar:crown"]')).toContainText("Level 3");
  await page.locator('[data-item="avatar:bolt"]').click();
  await expect(page.locator('[data-item="avatar:bolt"]')).toHaveAttribute("aria-pressed", "true");
});

test("the slip shows every bet type from day one", async ({ page }) => {
  await signUp(page, "AllModes");
  await page.goto("/");
  const slip = page.getByRole("complementary", { name: "Bet slip" });
  await pick(page, 0, "Moneyline");
  await expect(slip.getByRole("radiogroup", { name: "Bet type" }).getByRole("radio")).toHaveCount(4);
  await expect(slip.getByRole("radio", { name: "Same game" })).toBeVisible();
  await expect(slip.getByRole("radio", { name: "Teaser" })).toBeVisible();
  await expect(slip.getByRole("radio", { name: "Round robin" })).toBeVisible();
});
