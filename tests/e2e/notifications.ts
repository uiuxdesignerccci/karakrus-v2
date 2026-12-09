import { chromium, expect as baseExpect } from "@playwright/test";
import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { generateVAPIDKeys } from "web-push";
import { startTestServer } from "../helpers/server.ts";

const server = await startTestServer();
const db = new DatabaseSync(join(server.dataDir, "game.sqlite"));
const expect = baseExpect.configure({ timeout: 15000 });
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
try {
  browser = await chromium.launch({
    executablePath:
      process.env.CHROMIUM_PATH ||
      (existsSync("/usr/bin/chromium")
        ? "/usr/bin/chromium"
        : chromium.executablePath()),
    headless: true,
  });
  const player = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  const admin = await browser.newContext();
  const guest = await browser.newContext();
  const login = async (
    context: typeof player,
    staff = false,
    username = "player",
  ) => {
    const response = await context.request.post(server.url + "/api/login", {
      headers: { "X-KK-Portal": staff ? "admin" : "player" },
      data: staff
        ? { email: "admin@local.invalid", password: "MidnightAdmin123!" }
        : { email: `${username}@local.invalid`, password: "MidnightPlayer123!" },
    });
    expect(response.ok()).toBe(true);
  };
  await login(player);
  await login(admin, true);
  const uid = (await (await player.request.get(server.url + "/api/me")).json())
    .user.id;
  const page = await player.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (/hydration/i.test(message.text())) errors.push(message.text());
  });
  await page.goto(server.url + "/notifications");
  await expect(
    page.getByRole("heading", { name: "Notifications", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "No notifications yet" }),
  ).toBeVisible();
  await expect(
    page.getByText("Device alerts aren't available yet.", { exact: false }),
  ).toBeVisible();

  const created = await admin.request.post(server.url + "/api/admin/rooms", {
    headers: { "X-KK-Portal": "admin" },
    data: {
      name: "Notification table",
      subtitle: "",
      duration: 300,
      min_bet: 100,
      max_bet: 100000,
      min_players: 1,
    },
  });
  expect(created.status()).toBe(201);
  const room = (await created.json()).id;
  await expect(
    page.getByRole("button", { name: "Notifications, 1 unread", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".notification-toasts")).toContainText("New room");
  await expect(page.locator('[data-effect="room_created"] svg')).toHaveCSS(
    "animation-name",
    /^notification-icon-appear/,
  );
  await page
    .getByRole("button", { name: "Notifications, 1 unread", exact: true })
    .click();
  await expect(
    page.getByRole("region", { name: "Recent notifications" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("region", { name: "Recent notifications" }),
  ).not.toBeVisible();
  await expect(
    page.getByRole("button", { name: "Notifications, 1 unread", exact: true }),
  ).toBeFocused();
  await page
    .locator(".notifications-heading")
    .getByRole("button", { name: "Mark all read" })
    .click();
  await expect(page.locator(".notification-card.unread")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Notifications", exact: true }),
  ).toBeVisible();

  const action = async (action: string, extra = {}) => {
    const response = await admin.request.post(
      server.url + `/api/admin/rooms/${room}/action`,
      {
        headers: { "X-KK-Portal": "admin" },
        data: { action, round_number: 1, ...extra },
      },
    );
    expect(response.ok()).toBe(true);
  };
  await action("start");
  await player.request.post(server.url + `/api/rooms/${room}/bets`, {
    data: { side: "kara", amount: 200, round_number: 1 },
  });
  db.prepare("UPDATE rooms SET status='closed' WHERE id=?").run(room);
  await action("settle", { result: "kara" });
  await expect(page.locator(".notification-history")).toContainText(
    "Winning bet settled",
  );
  await expect(page.locator(".notification-settlement")).toContainText(
    "1.9 coins",
  );
  await expect(page.locator(".notification-toasts")).toContainText(
    "Winning bet settled",
  );
  await expect(page.locator(".outcome-effect")).toHaveAttribute(
    "data-outcome",
    "win",
  );
  await expect(page.locator(".outcome-effect")).toHaveAttribute(
    "data-room",
    String(room),
  );
  await expect(page.locator(".outcome-effect")).toContainText(`Room #${room}`);
  await expect(page.locator(".outcome-effect .reward-coin")).toHaveCount(24);
  await expect(page.locator(".outcome-effect")).toHaveCSS("opacity", "1");
  await expect
    .poll(() =>
      page.locator(".outcome-effect .reward-coin").evaluateAll((coins) =>
        coins.some((coin) => {
          const rect = coin.getBoundingClientRect();
          return rect.top > 80 && rect.bottom < innerHeight - 80;
        }),
      ),
    )
    .toBe(true);
  await page.screenshot({ path: "/tmp/kara-notification-coin-win.png" });
  await page.reload();
  await expect(page.locator(".notification-history")).toContainText(
    "Winning bet settled",
  );
  await expect(page.locator(".notification-toast")).toHaveCount(0);
  await expect(page.locator(".outcome-effect")).toHaveCount(0);

  // Another tab sees persisted read state through the same live/polling channel.
  const other = await player.newPage();
  await other.goto(server.url + "/notifications");
  await expect(other.locator(".notification-card.unread")).toHaveCount(1);
  await page
    .getByRole("button", { name: "Mark Winning bet settled as read" })
    .click();
  await expect(other.locator(".notification-card.unread")).toHaveCount(0);
  await other.close();

  for (let index = 0; index < 34; index++)
    db.prepare(
      "INSERT INTO player_notifications(user_id,event_key,kind,title,body,created) VALUES(?,?,'coins_received',?,'A saved update.',?)",
    ).run(uid, `browser-${index}`, `Earlier update ${index}`, Date.now());
  await page.reload();
  await expect(page.locator(".notification-card")).toHaveCount(30);
  await page.getByRole("button", { name: "Load older notifications" }).click();
  await expect(page.locator(".notification-card")).toHaveCount(36);
  const historyTab = await player.newPage();
  await historyTab.goto(server.url + "/notifications");
  await historyTab
    .getByRole("button", { name: "Load older notifications" })
    .click();
  await historyTab
    .getByRole("button", { name: "Mark Earlier update 0 as read", exact: true })
    .click();
  await expect(
    page
      .locator(".notification-card")
      .filter({ hasText: "Earlier update 0" })
      .locator(".notification-unread-label"),
  ).toHaveCount(0);
  await historyTab.close();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: "/tmp/kara-notifications-desktop.png",
    fullPage: false,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: /Notifications, \d+ unread/ }).click();
  await expect(
    page.getByRole("region", { name: "Recent notifications" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  for (const width of [320, 360]) {
    await page.setViewportSize({ width, height: 844 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "/tmp/kara-notifications-mobile.png" });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Open menu", exact: true }).click();
  await page
    .locator(".mobile-nav-foot")
    .getByRole("button", { name: /Switch to .* mode/i })
    .click();
  await page.keyboard.press("Escape");
  await page.screenshot({ path: "/tmp/kara-notifications-dark.png" });
  await page.getByRole("button", { name: "Open menu", exact: true }).click();
  await page
    .locator(".mobile-nav-foot")
    .getByRole("button", { name: "Switch to light mode" })
    .click();
  await page.keyboard.press("Escape");

  // Polling recovers events when EventSource cannot connect.
  await page.route("**/api/events?**", (route) => route.abort());
  await page.reload();
  await expect(page.locator(".notification-card")).toHaveCount(30);
  const grant = await admin.request.post(
    server.url + `/api/admin/players/${uid}/coins`,
    { headers: { "X-KK-Portal": "admin" }, data: { amount: 125 } },
  );
  expect(grant.ok()).toBe(true);
  await expect(page.locator(".notification-history")).toContainText(
    "Staff added 1.25 coins",
  );
  expect(errors).toEqual([]);

  // Exercise permission only through the opt-in button, without a real push provider.
  const push = await browser.newContext();
  await push.addCookies(await player.cookies());
  const publicKey = generateVAPIDKeys().publicKey;
  await push.route("**/api/push/config", (route) =>
    route.fulfill({ json: { enabled: true, publicKey } }),
  );
  await push.route("**/api/push/subscription", (route) =>
    route.fulfill({ json: { ok: true } }),
  );
  await push.addInitScript(() => {
    const state = { prompts: 0, enabled: false };
    Object.assign(window, { pushTestState: state });
    Object.defineProperty(window, "PushManager", {
      value: function () {},
      configurable: true,
    });
    Object.defineProperty(window, "Notification", {
      value: {
        permission: "default",
        requestPermission: async () => {
          state.prompts++;
          return "granted";
        },
      },
      configurable: true,
    });
    const subscription = {
      endpoint: "https://fcm.googleapis.com/fcm/send/browser-fixture",
      toJSON: () => ({
        endpoint: "https://fcm.googleapis.com/fcm/send/browser-fixture",
        keys: {},
      }),
      unsubscribe: async () => {
        state.enabled = false;
        return true;
      },
    };
    const registration = {
      pushManager: {
        getSubscription: async () => (state.enabled ? subscription : null),
        subscribe: async () => {
          state.enabled = true;
          return subscription;
        },
      },
    };
    Object.defineProperty(navigator, "serviceWorker", {
      value: {
        register: async () => registration,
        ready: Promise.resolve(registration),
      },
      configurable: true,
    });
  });
  const pushPage = await push.newPage();
  await pushPage.goto(server.url + "/notifications");
  await expect(
    pushPage.getByRole("button", { name: "Enable device alerts" }),
  ).toBeVisible();
  expect(
    await pushPage.evaluate(() => (window as any).pushTestState.prompts),
  ).toBe(0);
  await pushPage.getByRole("button", { name: "Enable device alerts" }).click();
  await expect(
    pushPage.getByRole("button", { name: "Disable device alerts" }),
  ).toBeVisible();
  expect(
    await pushPage.evaluate(() => (window as any).pushTestState.prompts),
  ).toBe(1);
  await pushPage.getByRole("button", { name: "Disable device alerts" }).click();
  await expect(
    pushPage.getByRole("button", { name: "Enable device alerts" }),
  ).toBeVisible();
  await push.close();

  // Signing out clears the shared inbox before another account can use this browser.
  await player.request.post(server.url + "/api/logout", { data: {} });
  await login(player, false, "player_zero");
  await page.reload();
  await expect(page.locator(".notification-history")).not.toContainText(
    "Winning bet settled",
  );
  await expect(page.locator(".notification-history")).not.toContainText(
    "Staff added 1.25 coins",
  );
  const guestPage = await guest.newPage();
  await guestPage.goto(server.url + "/notifications");
  await expect(
    guestPage.getByRole("heading", {
      name: "Sign in to view your notifications",
    }),
  ).toBeVisible();
  await expect(guestPage.locator(".notification-bell")).toHaveCount(0);
  console.log(
    "Notification inbox, live alerts, read state, away results, mobile layout, polling, privacy, opt-in and account isolation passed.",
  );
} finally {
  await browser?.close();
  db.close();
  await server.stop();
}
