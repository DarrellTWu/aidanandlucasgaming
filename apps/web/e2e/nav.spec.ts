import { expect, test } from "./helpers";

test("mobile bottom bar reaches all five destinations", async ({ player }) => {
  const page = await player("SteamChaser", { viewport: { width: 390, height: 844 } });
  await page.goto("/");
  const bar = page.getByRole("navigation", { name: "Sections", exact: true });
  await expect(bar).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();
  await expect(bar.getByRole("link")).toHaveCount(5);
  const dests: [string, RegExp, string | RegExp][] = [
    ["Play", /\/play$/, "Play"],
    ["Leaders", /\/leaderboard$/, "Leaderboards"],
    ["Social", /\/(social|feed)$/, "Social"], // /social redirects to /feed
    ["Me", /\/me$/, "SteamChaser"],
    ["Board", /\/$/, "Today's matchups"],
  ];
  for (const [label, url, heading] of dests) {
    await bar.getByRole("link", { name: label, exact: true }).click();
    await expect(page).toHaveURL(url);
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    await expect(bar.getByRole("link", { name: label, exact: true })).toHaveAttribute("aria-current", "page");
  }
});

test("leaderboard metric, period and scope links", async ({ player }) => {
  const page = await player("SharpShooter22");
  await page.goto("/leaderboard");
  await expect(page.getByRole("heading", { name: "Leaderboards" })).toBeVisible();
  await expect(page.getByRole("table", { name: /Profit leaderboard/ }).first()).toBeVisible();

  await page.getByRole("navigation", { name: "Metric" }).getByRole("link", { name: "Skill" }).click();
  await expect(page).toHaveURL(/metric=skill/);
  await expect(page.getByRole("main")).toContainText(/Sharpness|Skill/);

  await page.getByRole("navigation", { name: "Period" }).getByRole("link", { name: "Week" }).click();
  await expect(page).toHaveURL(/period=week/);
  await expect(page).toHaveURL(/metric=skill/);

  await page.getByRole("navigation", { name: "Scope" }).getByRole("link", { name: "NBA" }).click();
  await expect(page).toHaveURL(/scope=nba/i);

  await page.getByRole("navigation", { name: "Scope" }).getByRole("link", { name: "Demo Crew" }).click();
  await expect(page).toHaveURL(/scope=group/);

  await page.getByRole("navigation", { name: "Metric" }).getByRole("link", { name: "Profit" }).click();
  await expect(page.getByRole("table", { name: /Profit leaderboard/ }).first()).toBeVisible();
});

test("board foregrounds the season prize and shows your standing", async ({ player }) => {
  const page = await player("Sharpshooter22");
  await page.goto("/");
  await expect(page.getByRole("region", { name: "Season prize" })).toContainText("Season champion wins tickets to a game");
  const standing = page.getByRole("region", { name: "Your standing" });
  await expect(standing).toBeVisible();
  await expect(standing).toContainText(/#\d+|Unranked/);
});
