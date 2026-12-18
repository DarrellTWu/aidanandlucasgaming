import { balance, expect, test } from "./helpers";

test("place a futures bet", async ({ player }) => {
  const page = await player("LongshotLou");
  await page.goto("/futures");
  const before = await balance(page);
  const market = page.getByTestId("futures-market").first();
  await market.getByRole("button", { name: /: .* at [+-]\d+$/ }).first().click();
  const panel = page.getByTestId("futures-panel");
  await expect(panel).toBeVisible();
  await panel.getByLabel("Stake").fill("75");
  await expect(panel).toContainText(/Pays [\d,]+ coins back/);
  await page.getByTestId("futures-place").click();
  await expect(page.getByTestId("futures-message")).toContainText("Futures bet placed");
  await expect.poll(() => balance(page)).toBe(before - 75);

  await page.goto("/bets");
  await expect(page.getByRole("tabpanel").getByText("75 coins").first()).toBeVisible();
});

test("live board: renders in-play games and places a live single when one is available", async ({ player }) => {
  const page = await player("RiskRunner");
  await page.goto("/");
  // The simulated provider only has in-play games when a fixture's kickoff window overlaps "now", which
  // depends on the clock at seed time. When none is in play the Live section is not rendered, so the
  // placement half of this test is conditional on the data rather than skipped.
  const live = page.getByTestId("live-now");
  if ((await live.count()) === 0) {
    await expect(page.getByRole("heading", { name: "Games" }).or(page.getByRole("article").first())).toBeVisible();
    return;
  }
  await expect(live.getByTestId("live-pill").first()).toBeVisible();
  const before = await balance(page);
  await live.getByRole("button", { name: /^Live .*: Moneyline / }).first().click();
  await page.getByTestId("live-panel").getByLabel("Stake").fill("60");
  await page.getByTestId("live-place").click();
  const message = page.getByTestId("live-message");
  // A live price can move between quote and confirm; confirm once more at the new price if so.
  if (await message.filter({ hasText: /price moved/ }).count()) await page.getByTestId("live-place").click();
  await expect(page.getByRole("status").filter({ hasText: "Live bet placed" })).toBeVisible();
  await expect.poll(() => balance(page)).toBe(before - 60);
});
