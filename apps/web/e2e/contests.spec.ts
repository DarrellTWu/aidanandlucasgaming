import { balance, expect, pick, setStake, slip, test } from "./helpers";

test("challenge a player to a duel and accept it", async ({ player }) => {
  const challenger = await player("DogDaysDev");
  await challenger.goto("/contests/duels");
  await challenger.getByLabel("Opponent display name").fill("StatsSavant7");
  await challenger.getByRole("button", { name: "Send challenge" }).click();
  await expect(challenger.getByText("Waiting for StatsSavant7 to accept.")).toBeVisible();
  const duelUrl = challenger.url();

  const opponent = await player("StatsSavant7");
  await opponent.goto("/contests/duels");
  const incoming = opponent.getByRole("region", { name: "Challenges for you" });
  await expect(incoming).toContainText("DogDaysDev");
  await incoming.getByRole("button", { name: "Accept" }).click();
  // Accepting lands on the duel page, head to head.
  await expect(opponent).toHaveURL(/\/contests\/[0-9a-f-]{36}$/);
  const h2h = opponent.getByRole("region", { name: "Head to head" });
  await expect(h2h).toContainText("DogDaysDev");
  await expect(h2h).toContainText("1,000 coins");

  // The challenger bets from the duel bankroll; the opponent cannot see the pick before the game starts.
  await challenger.goto("/");
  await challenger.getByLabel("Betting from:").selectOption({ index: 1 });
  await pick(challenger, 1, "Moneyline");
  await setStake(challenger, 100);
  await slip(challenger).getByRole("button", { name: "Place bet" }).click();
  await expect(slip(challenger).getByText(/Bet placed in the contest/)).toBeVisible();

  await opponent.reload();
  await expect(opponent.getByRole("region", { name: "Bets" })).not.toContainText("Moneyline");
  await expect(opponent.getByRole("region", { name: "Head to head" })).toContainText("1 bet");
  await challenger.goto(duelUrl);
  await expect(challenger.getByRole("region", { name: "Bets" })).toContainText("Moneyline");
});

test("join a featured tournament", async ({ player }) => {
  const page = await player("ClutchCarter");
  await page.goto("/contests");
  const featured = page.getByRole("region", { name: "Featured tournaments" });
  await featured.getByRole("button", { name: "Join (free)" }).first().click();

  // Joining opens the tournament page, with a separate 1,000-coin bankroll.
  await expect(page).toHaveURL(/\/contests\/[0-9a-f-]{36}$/);
  const standings = page.getByRole("table", { name: /^Standings for/ });
  await expect(standings).toContainText("ClutchCarter");
  await expect(standings).toContainText("1,000");

  // The bet slip can now bet from the tournament bankroll, leaving the season wallet alone.
  const before = await balance(page);
  await page.goto("/");
  await page.getByLabel("Betting from:").selectOption({ index: 1 });
  await pick(page, 1, "Moneyline");
  await setStake(page, 100);
  await slip(page).getByRole("button", { name: "Place bet" }).click();
  await expect(slip(page).getByText(/Bet placed in the contest/)).toBeVisible();
  expect(await balance(page)).toBe(before);
});

test("join a pick'em pool and save picks", async ({ player }) => {
  const page = await player("ColdTakeCass");
  await page.goto("/pools");
  await page.getByRole("region", { name: "Featured pools" }).getByRole("link", { name: /Pick'em/ }).first().click();
  await page.getByRole("button", { name: "Join (free)" }).click();
  await expect(page.getByText("You're in")).toBeVisible();

  // Team cards are labels around visually hidden radios, so click the card text.
  const picks = () => page.getByRole("region", { name: /^Your picks/ });
  const group = (n: number) => picks().getByRole("group").nth(n);
  await group(0).locator("label").nth(0).click();
  await group(1).locator("label").nth(1).click();
  await expect(group(0).getByRole("radio").nth(0)).toBeChecked();
  await picks().getByRole("button", { name: "Save picks" }).click();
  await expect(picks().getByRole("status").filter({ hasText: "Picks saved" })).toBeVisible();

  // Picks persist across a reload.
  await page.reload();
  await expect(group(0).getByRole("radio").nth(0)).toBeChecked();
  await expect(group(1).getByRole("radio").nth(1)).toBeChecked();
});
