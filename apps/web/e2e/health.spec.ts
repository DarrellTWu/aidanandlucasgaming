import { balance, expect, pick, setStake, slip, test } from "./helpers";

test("taking a break refuses bet placement", async ({ player }) => {
  const page = await player("NightOwlNico");
  await page.goto("/me");
  await page.getByRole("button", { name: "Break for 24 hours" }).click();
  await expect(page.getByText(/break/i).first()).toBeVisible();

  await page.goto("/");
  const before = await balance(page);
  await pick(page, 0, "Moneyline");
  await setStake(page, 100);
  await slip(page).getByRole("button", { name: "Place bet" }).click();
  await expect(slip(page).getByRole("status").filter({ hasText: /break/i })).toBeVisible();
  expect(await balance(page)).toBe(before);
});
