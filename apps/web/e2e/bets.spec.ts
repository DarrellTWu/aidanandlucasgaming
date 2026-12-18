import { balance, expect, pick, setStake, slip, test } from "./helpers";

test("place a single bet", async ({ player }) => {
  const page = await player("FavoriteFrank");
  await page.goto("/");
  const before = await balance(page);
  await pick(page, 0, "Moneyline");
  await expect(slip(page).getByText("1 leg")).toBeVisible();
  await setStake(page, 100);
  await slip(page).getByRole("button", { name: "Place bet" }).click();
  await expect(slip(page).getByText(/Bet placed/)).toBeVisible();
  await expect.poll(() => balance(page)).toBe(before - 100);

  await page.goto("/bets");
  await expect(page.getByRole("tabpanel").getByText(/Single|Moneyline/).first()).toBeVisible();
  await expect(page.getByRole("tabpanel").getByText("100 coins").first()).toBeVisible();
});

test("place a parlay from two games", async ({ player }) => {
  const page = await player("TotalsTina");
  await page.goto("/");
  const before = await balance(page);
  await pick(page, 0, "Moneyline");
  await pick(page, 1, "Spread");
  await expect(slip(page).getByText("2 legs")).toBeVisible();
  await expect(slip(page).getByTestId("slip-multiplier")).toContainText("×");
  await setStake(page, 150);
  await slip(page).getByRole("button", { name: "Lock in parlay" }).click();
  await expect(slip(page).getByText(/Bet placed/)).toBeVisible();
  await expect.poll(() => balance(page)).toBe(before - 150);

  await page.goto("/bets");
  await expect(page.getByText("Parlay (2 legs)").first()).toBeVisible();
});

test("place a same-game parlay", async ({ player }) => {
  const page = await player("TeaserTeddy");
  await page.goto("/");
  const before = await balance(page);
  await slip(page).getByRole("radio", { name: "Same game" }).click();
  await pick(page, 2, "Moneyline");
  await pick(page, 2, "Total");
  await expect(slip(page).getByText("2 legs")).toBeVisible();
  await expect(slip(page).getByTestId("slip-multiplier")).toContainText("×");
  await setStake(page, 100);
  await slip(page).getByRole("button", { name: "Lock in same-game parlay" }).click();
  await expect(slip(page).getByText(/Bet placed/)).toBeVisible();
  await expect.poll(() => balance(page)).toBe(before - 100);
});

test("close an open bet early", async ({ player }) => {
  const page = await player("HedgeHannah");
  await page.goto("/");
  const before = await balance(page);
  await pick(page, 3, "Moneyline");
  await setStake(page, 200);
  await slip(page).getByRole("button", { name: "Place bet" }).click();
  await expect(slip(page).getByText(/Bet placed/)).toBeVisible();
  await expect.poll(() => balance(page)).toBe(before - 200);

  await page.goto("/bets");
  await page.getByRole("button", { name: "Close bet" }).first().click();
  await expect(page.getByTestId("close-bet-sheet")).toContainText(/Close now for [\d,]+ coins\?/);
  const sheetText = (await page.getByTestId("close-bet-sheet").textContent()) ?? "";
  const value = Number(/Close now for ([\d,]+) coins/.exec(sheetText)![1]!.replace(/,/g, ""));
  await page.getByTestId("close-bet-confirm").click();
  // The stake comes back at its current value and the bet moves to Settled.
  await expect.poll(() => balance(page)).toBe(before - 200 + value);
  await expect(page.getByRole("tab", { name: /^Open \(0\)/ })).toBeVisible();
});

test("place a teaser", async ({ player }) => {
  const page = await player("OverUnderOwen");
  await page.goto("/");
  const before = await balance(page);
  await slip(page).getByRole("radio", { name: "Teaser" }).click();
  await pick(page, 0, "Spread");
  await pick(page, 1, "Total");
  await expect(slip(page).getByTestId("slip-multiplier")).toContainText("×");
  await setStake(page, 100);
  await slip(page).getByRole("button", { name: "Lock in teaser" }).click();
  await expect(slip(page).getByText(/Bet placed/)).toBeVisible();
  await expect.poll(() => balance(page)).toBe(before - 100);
});

test("place a round robin", async ({ player }) => {
  const page = await player("LineMovers");
  await page.goto("/");
  const before = await balance(page);
  await slip(page).getByRole("radio", { name: "Round robin" }).click();
  await pick(page, 0, "Moneyline");
  await pick(page, 1, "Moneyline");
  await pick(page, 2, "Moneyline");
  // Three picks, by 2s (selected by default): three parlays at 50 each.
  await expect(slip(page).getByRole("button", { name: /By 2s/ })).toHaveAttribute("aria-pressed", "true");
  await setStake(page, 50);
  await expect(slip(page).getByTestId("rr-total")).toContainText("3 × 50 = 150 coins");
  await slip(page).getByRole("button", { name: /^Place 3 parlays/ }).click();
  await expect(slip(page).getByText(/Round robin placed: 3 parlays/)).toBeVisible();
  await expect.poll(() => balance(page)).toBe(before - 150);
});
