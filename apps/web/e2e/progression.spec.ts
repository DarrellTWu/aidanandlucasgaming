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

test("a new player picks a main and teams, earns XP, levels up and equips a cosmetic", async ({ page }) => {
  await signUp(page, "XpRook");
  await expect(page).toHaveURL(/\/welcome$/);
  await expect(page.getByTestId("rookie-quests")).toContainText("Pick your main and teams");
  const bar = page.getByTestId("xp-bar");
  await expect(page.getByTestId("xp-level")).toHaveText("1");
  await expect(page.getByTestId("xp-text")).toHaveText("10 / 100 XP"); // the first visit is a streak day: 10 XP

  await page.goto("/me/teams");
  await page.getByRole("radio", { name: "NBA", exact: true }).check({ force: true });
  await page.getByRole("radio", { name: /Stardust Comets/ }).check({ force: true });
  await page.getByRole("radio", { name: /Harbor City Riptide/ }).check({ force: true });
  await page.getByTestId("save-teams").click();
  await expect(page.getByTestId("teams-saved")).toBeVisible();

  // Picking a main pays the 100 XP quest: level 2, with the level-up sheet offering Equip.
  await expect(page.getByTestId("xp-level")).toHaveText("2");
  await expect(page.getByTestId("xp-text")).toHaveText("10 / 150 XP");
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

test("a new player picks a main, sees three daily missions and rerolls one", async ({ page }) => {
  await signUp(page, "Missions");
  await page.goto("/me/teams");
  await page.getByRole("radio", { name: "NFL", exact: true }).check({ force: true });
  await page.getByTestId("save-teams").click();
  await expect(page.getByTestId("teams-saved")).toBeVisible();

  await page.goto("/me");
  await expect(page.getByTestId("main-chip")).toContainText("Your main: NFL");
  const panel = page.getByTestId("today-panel");
  await expect(panel).toBeVisible();
  await expect(panel.getByTestId("streak-chip")).toContainText("1 day");
  await expect(panel.getByTestId("mission-card")).toHaveCount(3);
  await expect(panel.getByTestId("mission-empty")).toHaveCount(0);
  const before = await panel.getByTestId("mission-card").evaluateAll((els) => els.map((e) => e.getAttribute("data-mission")));

  await panel.getByTestId("reroll").first().click();
  // the other two missions can still be rerolled; the rerolled slot cannot
  await expect(panel.getByTestId("reroll")).toHaveCount(2);
  await expect(panel.getByTestId("mission-card").first().getByTestId("reroll")).toHaveCount(0);
  await expect(panel.getByTestId("mission-card").nth(1).getByTestId("reroll")).toHaveCount(1);
  await expect(panel.getByTestId("reroll-note")).toContainText("Each mission can be rerolled once a day");
  await expect(panel.getByTestId("mission-card")).toHaveCount(3);
  const after = await panel.getByTestId("mission-card").evaluateAll((els) => els.map((e) => e.getAttribute("data-mission")));
  expect(after[0]).not.toBe(before[0]); // the rerolled slot changed
  expect(after.slice(1)).toEqual(before.slice(1)); // the others did not

  // The Board carries a compact version.
  await page.goto("/");
  await expect(page.getByTestId("today-card").getByTestId("mission-card")).toHaveCount(3);
});
