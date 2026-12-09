import { chromium, expect, type Page } from "@playwright/test";
import { existsSync } from "node:fs";
import { startTestServer } from "../helpers/server.ts";

const server = await startTestServer();
const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH ||
    (existsSync("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
      ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
      : chromium.executablePath()),
  headless: true,
  args: ["--no-sandbox"],
});
const errors: string[] = [];
async function page(mobile = false) {
  const context = await browser.newContext({
    viewport: mobile
      ? { width: 390, height: 844 }
      : { width: 1440, height: 1000 },
  });
  context.setDefaultTimeout(15000);
  const tab = await context.newPage();
  tab.on("pageerror", (error) => errors.push(error.message));
  tab.on("console", (message) => {
    if (/hydration|useAsyncData.*incompatible/i.test(message.text()))
      errors.push(message.text());
  });
  return tab;
}
async function signIn(
  tab: Page,
  admin = false,
  email = "admin@local.invalid",
  password = "MidnightAdmin123!",
) {
  await tab.goto(server.url + (admin ? "/admin/login" : "/login"));
  await tab
    .getByLabel("Email address", { exact: true })
    .fill(admin ? email : "player@local.invalid");
  await tab
    .getByLabel("Password", { exact: true })
    .fill(admin ? password : "MidnightPlayer123!");
  await tab.getByRole("button", { name: "Sign in", exact: true }).click();
}
try {
  const first = await page();
  await signIn(first);
  await expect(first).toHaveURL(server.url + "/lobby");
  const second = await page(true);
  await signIn(second);
  const existing = second.getByRole("region", { name: "Existing session" });
  await expect(existing).toContainText("active session");
  await second.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(existing).toHaveCount(0);
  await expect(
    first.getByRole("button", { name: "Sign out", exact: true }),
  ).toBeVisible();
  await second.getByRole("button", { name: "Sign in", exact: true }).click();
  await second
    .getByRole("button", {
      name: "End previous session and sign in",
      exact: true,
    })
    .focus();
  await second.keyboard.press("Enter");
  await expect(second).toHaveURL(server.url + "/lobby");
  await first.reload();
  await expect(
    first.getByRole("button", { name: "Sign out", exact: true }),
  ).toHaveCount(0);
  await second.goto(server.url + "/sessions");
  await expect(
    second.getByText("Current session", { exact: true }),
  ).toBeVisible();
  await expect(
    second.getByRole("heading", { name: "Session history", exact: true }),
  ).toBeVisible();
  await expect(
    second.getByText("Replaced by a new sign-in", { exact: true }),
  ).toBeVisible();
  await expect(
    second.getByText("Location: Local network", { exact: true }),
  ).toHaveCount(3);
  await second.screenshot({
    path: "/tmp/kk-sessions-mobile.png",
    fullPage: true,
  });
  expect(
    await second.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await second
    .getByRole("button", { name: "End session", exact: true })
    .click();
  await expect(second.getByRole("dialog")).toBeVisible();
  await second.getByRole("dialog").getByRole("button", { name: "Cancel", exact: true }).focus();
  await second.keyboard.press("Escape");
  await expect(second.getByRole("dialog")).toHaveCount(0);
  await second
    .getByRole("button", { name: "End session", exact: true })
    .click();
  await second
    .getByRole("button", { name: "Confirm end session", exact: true })
    .click();
  await expect(second).toHaveURL(server.url + "/login");

  const admin = await page();
  await signIn(admin, true);
  await expect(admin).toHaveURL(server.url + "/admin");
  await expect(
    admin.getByText("Staff signed in", { exact: true }),
  ).toBeVisible();
  const roles = await admin
    .context()
    .request.get(server.url + "/api/admin/roles", {
      headers: { "X-KK-Portal": "admin" },
    });
  const operatorRole = (await roles.json()).roles.find(
    (role: any) => role.name === "Operator",
  ).id;
  const created = await admin
    .context()
    .request.post(server.url + "/api/admin/staff", {
      headers: { "X-KK-Portal": "admin" },
      data: {
        firstName: "Nina",
        lastName: "Reyes",
        email: "browser-session@example.com",
        password: "Orbit23!Delta",
        roleId: operatorRole,
        roomIds: [1],
      },
    });
  expect(created.status()).toBe(201);
  const operator = await page();
  await signIn(operator, true, "browser-session@example.com", "Orbit23!Delta");
  await expect(operator).toHaveURL(server.url + "/admin/rooms");
  const denied = await operator
    .context()
    .request.put(server.url + "/api/admin/settings", {
      headers: { "X-KK-Portal": "admin" },
      data: { announcement: "Denied" },
    });
  expect(denied.status()).toBe(403);
  await admin.reload();
  await expect(admin.getByText("Failed", { exact: true })).toBeVisible();
  await admin.screenshot({ path: "/tmp/kk-audit-desktop.png", fullPage: true });
  await admin.getByRole("link", { name: "Sessions", exact: true }).click();
  await expect(
    admin
      .getByRole("main")
      .getByRole("heading", { name: "Sessions", exact: true }),
  ).toBeVisible();
  await expect(
    admin.getByRole("heading", { name: "Session history", exact: true }),
  ).toBeVisible();
  await admin
    .getByPlaceholder("Find a player…", { exact: true })
    .fill("player");
  await admin.getByRole("combobox", { name: "By Player", exact: true }).selectOption({ label: "Alex Reyes · player@local.invalid" });
  await admin.getByRole("button", { name: "Search", exact: true }).click();
  await expect(
    admin.getByText("Alex Reyes · player@local.invalid · Player", { exact: true }),
  ).toHaveCount(2);
  await expect(
    admin.getByRole("combobox", { name: "By Staff or Admin", exact: true }),
  ).toBeDisabled();
  const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
  await admin.getByLabel("Date signed in · Asia/Manila", { exact: true }).fill(today);
  await admin.getByRole("button", { name: "Search", exact: true }).click();
  await expect(
    admin.getByText("Alex Reyes · player@local.invalid · Player", { exact: true }),
  ).toHaveCount(2);
  await admin
    .getByRole("checkbox", { name: "Show active sessions", exact: true })
    .click();
  await expect(
    admin.getByText("No session history found.", { exact: true }),
  ).toBeVisible();
  await admin
    .getByRole("checkbox", { name: "Show active sessions", exact: true })
    .click();
  await expect(
    admin.getByText("Alex Reyes · player@local.invalid · Player", { exact: true }),
  ).toHaveCount(2);
  await admin.getByLabel("Date signed in · Asia/Manila", { exact: true }).fill("2020-01-01");
  await admin.getByRole("button", { name: "Search", exact: true }).click();
  await expect(
    admin.getByText("No session history found.", { exact: true }),
  ).toBeVisible();
  await admin.getByLabel("Date signed in · Asia/Manila", { exact: true }).fill("");
  await admin.getByRole("combobox", { name: "Account type", exact: true }).selectOption("admin");
  await admin
    .getByPlaceholder("Find staff or admin…", { exact: true })
    .fill("browser-session@example.com");
  await admin.getByRole("combobox", { name: "By Staff or Admin", exact: true }).selectOption({ label: "Nina Reyes · browser-session@example.com" });
  await admin
    .getByLabel("Search accounts", { exact: true })
    .fill("browser-session@example.com");
  await admin
    .getByRole("checkbox", { name: "Show active sessions", exact: true })
    .click();
  await expect(
    admin.locator(".session-list li").getByText("Nina Reyes", { exact: false }),
  ).toBeVisible();
  await expect(
    admin.getByText("Alex Reyes · player@local.invalid · Player", { exact: true }),
  ).toHaveCount(0);
  await admin.screenshot({
    path: "/tmp/kk-session-history-admin.png",
    fullPage: true,
  });
  await admin.setViewportSize({ width: 390, height: 844 });
  expect(
    await admin.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
  await admin.screenshot({
    path: "/tmp/kk-session-filters-mobile.png",
    fullPage: true,
  });
  await admin.setViewportSize({ width: 1440, height: 1000 });
  await admin.getByRole("link", { name: "Staff", exact: true }).click();
  const staff = admin
    .locator("li")
    .filter({ hasText: "browser-session@example.com" });
  await staff.getByRole("button", { name: "Sessions", exact: true }).click();
  await expect(admin.getByRole("dialog")).toContainText("Chrome");
  await admin
    .getByRole("dialog")
    .getByRole("button", { name: "End session", exact: true })
    .click();
  await admin
    .getByRole("button", { name: "Confirm end session", exact: true })
    .click();
  await expect(
    admin.getByText("No active session.", { exact: true }),
  ).toBeVisible();
  await operator.reload();
  await expect(operator).toHaveURL(server.url + "/admin/login");
  await expect(admin.getByRole("dialog")).toHaveCount(1);
  await admin.getByRole("dialog").getByRole("button", { name: "Refresh history", exact: true }).focus();
  await admin.keyboard.press("Escape");
  await expect(admin.getByRole("dialog")).toHaveCount(0);
  await admin.getByRole("link", { name: "Settings", exact: true }).click();
  await expect(
    admin.getByText("Current session", { exact: true }),
  ).toBeVisible();
  await admin.getByRole("button", { name: "End session", exact: true }).click();
  await admin
    .getByRole("button", { name: "Confirm end session", exact: true })
    .click();
  await expect(admin).toHaveURL(server.url + "/admin/login");
  expect(errors).toEqual([]);
  console.log(
    "Session history, location labels, account filtering, recovery, mobile layout, keyboard confirmations, staff revocation and audit outcomes passed.",
  );
} catch (error) {
  for (const context of browser.contexts()) {
    for (const tab of context.pages())
      if (tab.url().endsWith("/admin/sessions")) {
        console.log(await tab.getByRole("main").ariaSnapshot());
        await tab.screenshot({
          path: "/tmp/kk-session-filter-failure.png",
          fullPage: true,
        });
      }
  }
  throw error;
} finally {
  await browser.close();
  await server.stop();
}
