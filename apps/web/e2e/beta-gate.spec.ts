// Runs only with E2E_BETA_GATE=1 (`pnpm --filter web e2e:beta`): the server is started with BETA_GATE=on and
// ADMIN_USER_IDS=demo_sharpshooter22 (the seeded SharpShooter22), and the seed adds the dev code BETA-DEV1 (unlimited).
import type { Browser, Page } from "@playwright/test";
import { PASSWORD, expect, test } from "./helpers";

const port = process.env.E2E_PORT ?? "3100";
let ipSeq = 0;
const tag = () => `${Date.now().toString(36)}${(ipSeq++).toString(36)}`;

// A fresh client IP per visitor: sign-ups and code attempts are rate limited per IP.
async function visitor(browser: Browser, ip: string) {
  const context = await browser.newContext({ baseURL: `http://localhost:${port}`, extraHTTPHeaders: { "x-forwarded-for": ip } });
  return { context, page: await context.newPage() };
}

async function fillAccount(page: Page, name: string) {
  await page.getByLabel("Display name").fill(name);
  await page.getByLabel("Email", { exact: true }).fill(`${name.toLowerCase()}@e2e.invalid`);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByLabel("I am 18 or older").check();
}

test("gated sign-up: explains the beta, needs a valid code, takes the dev code and the waitlist", async ({ browser }) => {
  const { context, page } = await visitor(browser, "10.90.1.1");
  await page.goto("/sign-up");
  await expect(page.getByText("Private beta")).toBeVisible();
  await expect(page.getByLabel("Invite code")).toBeVisible();

  // No code, and a wrong code, are refused with a message.
  const name = `bg_${tag()}`.slice(0, 20);
  await fillAccount(page, name);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/sign-up/);
  await page.getByLabel("Invite code").fill("ZZZZ-ZZZZ");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("That invite code isn't valid")).toBeVisible();

  // The dev code works (hyphen and case are forgiven).
  await page.getByLabel("Invite code").fill("beta-dev1");
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/welcome$/);
  await context.close();

  // Waitlist from the signed-out page.
  const wl = await visitor(browser, "10.90.1.2");
  await wl.page.goto("/sign-up");
  const email = `wait_${tag()}@e2e.invalid`;
  await wl.page.getByLabel("Your email").fill(email);
  await wl.page.getByRole("button", { name: "Join the waitlist" }).click();
  await expect(wl.page.getByRole("status").filter({ hasText: "on the list" })).toBeVisible();
  await wl.context.close();

  // Direct hits on the raw auth endpoint do not bypass the gate.
  const res = await browser.newContext().then((c) => c.request.post(`http://localhost:${port}/api/auth/sign-up/email`, {
    data: { email: "x@e2e.invalid", password: PASSWORD, name: "xxx", displayName: "xxx" },
    headers: { origin: `http://localhost:${port}`, "x-forwarded-for": "10.90.1.3" },
  }));
  expect(res.status()).toBe(403);
});

test("a group invite from a member is enough; a ?ref= link is not", async ({ browser, player }) => {
  const owner = await player("TotalsTina");
  const groupName = `Beta Crew ${tag()}`.slice(0, 40);
  await owner.goto("/groups");
  await owner.getByLabel("Group name").fill(groupName);
  await owner.getByRole("button", { name: "Create group" }).click();
  const invite = await owner.getByRole("textbox", { name: "Invite link" }).inputValue();

  const friend = await visitor(browser, "10.90.2.1");
  await friend.page.goto(new URL(invite).pathname);
  await friend.page.getByRole("link", { name: "Sign up to join" }).click();
  await expect(friend.page.getByText(`You're joining`)).toBeVisible();
  await fillAccount(friend.page, `bgf_${tag()}`.slice(0, 20));
  await friend.page.getByRole("button", { name: "Create account" }).click();
  await expect(friend.page.getByRole("heading", { level: 1, name: groupName })).toBeVisible();
  await friend.context.close();

  const sharer = await visitor(browser, "10.90.2.2");
  await sharer.page.goto("/sign-up?ref=TotalsTina");
  await fillAccount(sharer.page, `bgr_${tag()}`.slice(0, 20));
  await sharer.page.getByRole("button", { name: "Create account" }).click();
  await expect(sharer.page).toHaveURL(/\/sign-up/);
  await expect(sharer.page.getByLabel("Invite code")).toBeVisible();
  await sharer.context.close();
});

test("admin page: 404 for others; admins create, share, use and revoke codes and invite from the waitlist", async ({ browser, player }) => {
  const other = await player("TotalsTina");
  const notFound = await other.goto("/admin/beta");
  expect(notFound?.status()).toBe(404);

  // A waitlist entry to invite.
  const wl = await visitor(browser, "10.90.3.1");
  await wl.page.goto("/sign-up");
  const email = `wait_${tag()}@e2e.invalid`;
  await wl.page.getByLabel("Your email").fill(email);
  await wl.page.getByLabel("Anything we should know?").fill("friend of Aidan");
  await wl.page.getByRole("button", { name: "Join the waitlist" }).click();
  await expect(wl.page.getByRole("status").filter({ hasText: "on the list" })).toBeVisible();
  await wl.context.close();

  const admin = await player("SharpShooter22");
  await admin.goto("/admin/beta");
  await expect(admin.getByRole("heading", { level: 1, name: "Beta invites" })).toBeVisible();

  // Create a 1-use code.
  const label = `E2E ${tag()}`;
  await admin.getByLabel("Label").fill(label);
  await admin.getByLabel("Max uses").fill("1");
  await admin.getByRole("button", { name: "Create code" }).click();
  await expect(admin.getByRole("status").filter({ hasText: /^Created / })).toBeVisible();
  const card = admin.getByRole("region", { name: /^Code / }).filter({ hasText: label });
  await expect(card).toContainText("0 / 1 used");
  const link = await card.getByRole("textbox", { name: "Invite link" }).inputValue();
  expect(link).toMatch(/\/sign-up\?beta=[A-Z0-9]{8}$/);

  // Using the link: the field is prefilled, sign-up works once, a second try says used up.
  const first = await visitor(browser, "10.90.3.2");
  await first.page.goto(new URL(link).pathname + new URL(link).search);
  await expect(first.page.getByLabel("Invite code")).toHaveValue(/^[A-Z0-9]{8}$/);
  await fillAccount(first.page, `bga_${tag()}`.slice(0, 20));
  await first.page.getByRole("button", { name: "Create account" }).click();
  await expect(first.page).toHaveURL(/\/welcome$/);
  await first.context.close();
  const second = await visitor(browser, "10.90.3.3");
  await second.page.goto(new URL(link).pathname + new URL(link).search);
  await fillAccount(second.page, `bgb_${tag()}`.slice(0, 20));
  await second.page.getByRole("button", { name: "Create account" }).click();
  await expect(second.page.locator("p[role=alert]")).toContainText("used up");
  await second.context.close();

  await admin.reload();
  await expect(card).toContainText("1 / 1 used");
  await expect(card).toContainText("exhausted");

  // A second code can be revoked.
  await admin.getByLabel("Label").fill(`${label} b`);
  await admin.getByRole("button", { name: "Create code" }).click();
  const card2 = admin.getByRole("region", { name: /^Code / }).filter({ hasText: `${label} b` });
  await card2.getByRole("button", { name: "Revoke" }).click();
  await expect(card2).toContainText("revoked");
  await expect(card2.getByRole("button", { name: "Revoke" })).toHaveCount(0);

  // Waitlist shortcut shows a link to send by hand.
  const entry = admin.getByRole("region", { name: `Waitlist ${email}` });
  await expect(entry).toContainText("friend of Aidan");
  await entry.getByRole("button", { name: "Create a 1-use code" }).click();
  await expect(entry.getByRole("textbox", { name: "Invite link" })).toHaveValue(/\/sign-up\?beta=[A-Z0-9]{8}$/);
});
