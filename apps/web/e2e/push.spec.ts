import { expect, test } from "@playwright/test";

async function signUp(page: import("@playwright/test").Page, label: string) {
  const name = `${label}_${Date.now().toString(36)}`.slice(0, 20);
  await page.goto("/sign-up");
  await page.getByLabel("Display name").fill(name);
  await page.getByLabel("Email").fill(`${name.toLowerCase()}@e2e.test`);
  await page.getByLabel("Password").fill("password123");
  await page.getByLabel("I am 18 or older").check();
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("status", { name: /^Balance:/ })).toBeVisible();
}

test("push opt-in: the card never prompts on load, the toggle turns pings on and off and persists", async ({ page, context }) => {
  // Headless Chromium has no push service, so stub the subscription; the permission and service worker are real.
  await context.setExtraHTTPHeaders({ "x-forwarded-for": "10.77.7.1" }); // own client IP: sign-ups are rate-limited per IP
  await context.grantPermissions(["notifications"]);
  await page.addInitScript(() => {
    const w = window as unknown as { __promptCount: number };
    w.__promptCount = 0;
    const orig = Notification.requestPermission.bind(Notification);
    Notification.requestPermission = (...a: Parameters<typeof orig>) => {
      w.__promptCount += 1;
      return orig(...a);
    };
    let current: unknown = null;
    PushManager.prototype.subscribe = async function () {
      const endpoint = "https://push.example.test/send/e2e-" + Math.random().toString(36).slice(2);
      const json = { endpoint, keys: { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM", auth: "tBHItJI5svbpez7KI4CCXg" } };
      current = { endpoint, toJSON: () => json, unsubscribe: async () => ((current = null), true) };
      return current as PushSubscription;
    };
    PushManager.prototype.getSubscription = async () => current as PushSubscription | null;
  });

  await signUp(page, "PushRook");
  await page.goto("/notifications");
  const card = page.getByTestId("push-opt-in");
  await expect(card).toContainText("Get a ping when your bets settle and when challenges arrive");
  expect(await page.evaluate(() => (window as unknown as { __promptCount: number }).__promptCount)).toBe(0); // no prompt on load

  await page.goto("/me");
  const settings = page.getByTestId("push-settings");
  await expect(page.getByTestId("push-state")).toHaveText("Pings are off");
  await page.getByTestId("push-enable").click();
  await expect(page.getByTestId("push-state")).toHaveText("Pings are on");
  await expect(settings.getByRole("checkbox", { name: /Bets/ })).toBeChecked();

  // Persisted server-side: still on after a reload, and the card on /notifications is gone.
  await page.reload();
  await expect(page.getByTestId("push-state")).toHaveText("Pings are on");
  await page.goto("/notifications");
  await expect(page.getByTestId("push-opt-in")).toHaveCount(0);

  await page.goto("/me");
  await page.getByTestId("push-disable").click();
  await expect(page.getByTestId("push-state")).toHaveText("Pings are off");
  await page.reload();
  await expect(page.getByTestId("push-state")).toHaveText("Pings are off");
});
