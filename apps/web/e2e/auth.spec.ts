import { expect, test } from "@playwright/test";

test("sign up a new player with the 18+ attestation", async ({ page }) => {
  const name = `E2E_${Date.now().toString(36)}`.slice(0, 20);
  await page.goto("/sign-up");

  // The attestation is required: without it the account is not created.
  await page.getByLabel("Display name").fill(name);
  await page.getByLabel("Email").fill(`${name.toLowerCase()}@e2e.test`);
  await page.getByLabel("Password").fill("password123");
  await expect(page.getByLabel("I am 18 or older")).not.toBeChecked();
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/sign-up/);

  await page.getByLabel("I am 18 or older").check();
  await page.getByRole("button", { name: "Create account" }).click();

  // Signed in (the season wallet is the 10,000 start plus the backfilled daily coins).
  await expect(page.getByRole("status", { name: /^Balance: [\d,]+ coins/ })).toBeVisible();
  // New players land on the welcome step, then the odds guide ticks the first starter item.
  await expect(page).toHaveURL(/\/welcome$/);
  await expect(page.getByTestId("welcome-headline")).toContainText("coins to play with");
  await page.getByRole("link", { name: "Learn odds" }).click();
  await expect(page.getByRole("heading", { name: "What the number means" })).toBeVisible();
  // The guide is marked read by a background call after the page renders; reload the Board until it shows.
  const starter = page.getByTestId("starter-checklist");
  await expect(async () => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Today's matchups" })).toBeVisible();
    await expect(starter.getByRole("heading", { name: "Your starter list" })).toBeVisible();
    await expect(starter.getByLabel("1 of 5 done")).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15000 });

  // Sign out and back in.
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(`${name.toLowerCase()}@e2e.test`);
  await page.getByLabel("Password").fill("password123");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("status", { name: /^Balance:/ })).toBeVisible();
});

test("wrong password shows an error", async ({ page }) => {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill("favoritefrank@seed.test");
  await page.getByLabel("Password").fill("not-the-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /\w/ })).toBeVisible();
});
