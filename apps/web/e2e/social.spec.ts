import { balance, expect, game, pick, setStake, slip, test } from "./helpers";

test("create a group and join it from the invite link in a second browser context", async ({ player }) => {
  const owner = await player("BankrollBea");
  const groupName = `E2E Crew ${Date.now().toString(36)}`;
  await owner.goto("/groups");
  await owner.getByLabel("Group name").fill(groupName);
  await owner.getByRole("button", { name: "Create group" }).click();
  await expect(owner.getByRole("heading", { level: 1, name: groupName })).toBeVisible();
  await expect(owner.getByText("1 member", { exact: false }).first()).toBeVisible();
  const invite = await owner.getByRole("textbox", { name: "Invite link" }).inputValue();
  expect(invite).toMatch(/\/join\/[A-Za-z0-9]+$/);

  const friend = await player("RookieRoller");
  await friend.goto(new URL(invite).pathname);
  await expect(friend.getByRole("main")).toContainText(groupName);
  await friend.getByRole("button", { name: /^Join/ }).click();
  await expect(friend.getByRole("heading", { level: 1, name: groupName })).toBeVisible();
  await expect(friend.getByText("2 members")).toBeVisible();

  // The owner sees the new member after a reload.
  await owner.reload();
  await expect(owner.getByText("2 members")).toBeVisible();
});

test("tail a friend's shared open pick", async ({ player }) => {
  // ParlayPriest shares open picks (seeded). Place a fresh single so there is a known pick to tail.
  const sharer = await player("ParlayPriest");
  await sharer.goto("/");
  const target = game(sharer, 6).getByRole("button", { name: /: Moneyline / }).first();
  const label = (await target.getAttribute("aria-label"))!; // "A @ B: Moneyline Team at +120"
  const matchup = label.split(": ")[0]!;
  await pick(sharer, 6, "Moneyline");
  await setStake(sharer, 100);
  await slip(sharer).getByRole("button", { name: "Place bet" }).click();
  await expect(slip(sharer).getByText(/Bet placed/)).toBeVisible();

  const tailer = await player("SharpShooter22");
  await tailer.goto("/social");
  const shared = tailer.getByRole("region", { name: "Shared open picks" });
  // Cards are list items that hold a Tail button (legs are nested list items without one).
  const card = shared.getByRole("listitem").filter({ hasText: matchup }).filter({ has: tailer.getByRole("button", { name: "Tail" }) });
  await expect(card).toHaveCount(1);
  await card.getByRole("button", { name: "Tail" }).click();

  // Tailing loads the picks into the slip at current odds; the tailer chooses the stake.
  await expect(tailer.getByTestId("slip-origin").first()).toContainText("Tailing ParlayPriest");
  const before = await balance(tailer);
  await setStake(tailer, 120);
  await slip(tailer).getByRole("button", { name: "Place bet" }).click();
  await expect(slip(tailer).getByText(/Bet placed/)).toBeVisible();
  await expect.poll(() => balance(tailer)).toBe(before - 120);
  await tailer.goto("/bets");
  await expect(tailer.getByRole("tabpanel").getByText(matchup).first()).toBeVisible();
});

test("following a player notifies them: bell count, list, click marks read", async ({ player }) => {
  const star = await player("ClutchCarter");
  // Seeded settlements leave some unread items: clear them so the count is exact.
  await star.goto("/notifications");
  const markAll = star.getByRole("button", { name: "Mark all read" });
  if (await markAll.isVisible()) await markAll.click();
  await expect(star.getByTestId("notification-count")).toHaveCount(0);

  const fan = await player("NightOwlNico");
  await fan.goto("/u/ClutchCarter");
  await fan.getByRole("button", { name: "Follow ClutchCarter" }).click();
  await expect(fan.getByRole("button", { name: "Unfollow ClutchCarter" })).toBeVisible();

  // The count is server-rendered, so it refreshes on navigation.
  await star.goto("/");
  await expect(star.getByTestId("notification-count")).toHaveText("1");
  await expect(star.getByRole("link", { name: "Notifications, 1 unread" })).toBeVisible();
  await star.getByTestId("notification-bell").click();
  await expect(star.getByRole("heading", { level: 1, name: "Notifications" })).toBeVisible();
  const item = star.getByRole("button", { name: /NightOwlNico followed you/ });
  await expect(item).toBeVisible();
  await expect(item).toContainText("Unread");
  await item.click();

  // Clicking marks it read and goes to the follower's profile.
  await expect(star).toHaveURL(/\/u\/NightOwlNico$/);
  await star.goto("/notifications");
  await expect(star.getByRole("button", { name: /NightOwlNico followed you/ })).not.toContainText("Unread");
});
