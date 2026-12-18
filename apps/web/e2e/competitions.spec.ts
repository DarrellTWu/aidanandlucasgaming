import { expect, test } from "./helpers";

const stamp = () => Date.now().toString(36);

test("survivor pool: join the seeded not-yet-started pool, pick a team, pick persists", async ({ player }) => {
  const page = await player("MoneylineMara");
  // seed.ts creates "NBA Survivor - fresh start", which begins tomorrow so entry is still open.
  await page.goto("/pools");
  await page.getByRole("link", { name: /NBA Survivor - fresh start/ }).first().click();
  await page.getByRole("button", { name: "Join (free)" }).click();
  await expect(page.getByText("You're in")).toBeVisible();

  // Team cards are labels around visually hidden radios.
  const picks = page.locator("section", { has: page.getByRole("heading", { name: /^Choose one team/ }) });
  const first = picks.getByRole("radio").first();
  await first.locator("xpath=ancestor::label").click();
  await expect(first).toBeChecked();
  await expect(page.getByText(/^Picked /)).toBeVisible();

  await page.reload();
  await expect(picks.getByRole("radio").first()).toBeChecked();
  await expect(picks.getByText("Your pick", { exact: true })).toBeVisible();
});

test("bracket: create, then a second player joins from the invite link", async ({ player }) => {
  const owner = await player("HomeFieldHank");
  await owner.goto("/play");
  await owner.getByLabel("Bracket name").fill(`Knockout ${stamp()}`);
  await owner.getByLabel("Players").selectOption("4");
  await owner.getByRole("button", { name: "Create bracket" }).click();
  await expect(owner).toHaveURL(/\/brackets\/[0-9a-f-]{36}/);
  await expect(owner.getByRole("heading", { name: "Invite friends" })).toBeVisible();
  const invite = await owner.getByRole("textbox", { name: "Invite link" }).inputValue();
  const players = owner.getByRole("region", { name: "Players" }).or(owner.locator("section[aria-labelledby=players]"));
  await expect(players).toContainText("HomeFieldHank");

  const friend = await player("UnderdogUlysses");
  const url = new URL(invite);
  await friend.goto(url.pathname + url.search); // the invite code is in the query string
  await friend.getByRole("button", { name: "Join bracket (free)" }).click();
  await expect(friend.locator("section[aria-labelledby=players]")).toContainText("UnderdogUlysses");

  await owner.reload();
  await expect(owner.locator("section[aria-labelledby=players]")).toContainText("UnderdogUlysses");
});

test("group league: start a league and see its schedule", async ({ player }) => {
  const owner = await player("SteamChaser");
  await owner.goto("/groups");
  await owner.getByLabel("Group name").fill(`League crew ${stamp()}`);
  await owner.getByRole("button", { name: "Create group" }).click();
  await expect(owner.getByRole("heading", { level: 1 })).toBeVisible();
  const invite = await owner.getByRole("textbox", { name: "Invite link" }).inputValue();

  const friend = await player("FadeTheCrowd");
  await friend.goto(new URL(invite).pathname);
  await friend.getByRole("button", { name: /^Join/ }).first().click();
  await expect(friend.getByRole("heading", { level: 1 })).toBeVisible();

  await owner.reload();
  await expect(owner.getByRole("heading", { name: "Start a league" })).toBeVisible();
  await owner.getByLabel("League name").fill(`Crew League ${stamp()}`);
  await owner.getByRole("button", { name: "Create league" }).click();
  await expect(owner).toHaveURL(/\/leagues\/[0-9a-f-]{36}/);
  await expect(owner.getByRole("heading", { name: "Schedule" })).toBeVisible();
  await expect(owner.getByRole("heading", { name: "Members" })).toBeVisible();
  await expect(owner.getByRole("heading", { name: "Standings" })).toBeVisible();
});
