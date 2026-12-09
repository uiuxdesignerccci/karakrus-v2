import { chromium, expect, type Page } from "@playwright/test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { Database } from "../../server/database/index.ts";
import { startTestServer } from "../helpers/server.ts";
import { seedCreditHistory } from "../helpers/creditHistory.ts";

const server = await startTestServer();
const db = new Database({ file: join(server.dataDir, "game.sqlite") });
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
async function makePage() {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1100 },
    colorScheme: "light",
  });
  context.setDefaultTimeout(15000);
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (/hydration|useAsyncData.*incompatible/i.test(message.text()))
      errors.push(message.text());
  });
  return page;
}
async function login(
  page: Page,
  email: string,
  admin = false,
  password = "MidnightPlayer123!",
) {
  await page.goto(
    server.url +
      (admin ? "/admin/login" : "/login?redirect=/buy-credits/history"),
  );
  await page.getByLabel("Email address", { exact: true }).fill(email);
  await page.getByPlaceholder("Your password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}
try {
  const page = await makePage();
  await page.goto(server.url + "/buy-credits/history");
  await expect(
    page.getByRole("heading", { name: "Sign in to view your payment history" }),
  ).toBeVisible();
  await login(page, "player_zero@local.invalid");
  await expect(
    page.getByRole("heading", { name: "No purchases yet", exact: true }),
  ).toBeVisible();
  const { fixtures } = await seedCreditHistory(db);
  await page.reload();
  const history = page.getByRole("region", {
    name: "Payment history",
    exact: true,
  });
  const rows = history.locator("tbody tr");
  const pager = history.getByRole("navigation", {
    name: "Payment history pages",
  });
  await expect(rows).toHaveCount(10);
  await expect(pager).toContainText("27 transactions");
  await pager.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page).toHaveURL(/page=2/);
  await expect(pager).toContainText("Page 2 of 3");
  await history
    .getByRole("combobox", { name: "Status", exact: true })
    .selectOption("pending");
  await history
    .getByRole("combobox", { name: "Credit bundle", exact: true })
    .selectOption("500");
  await history
    .getByRole("combobox", { name: "Payment mode", exact: true })
    .selectOption("test");
  await history
    .getByLabel("From date · Asia/Manila", { exact: true })
    .fill("2026-12-08");
  await history
    .getByLabel("To date · Asia/Manila", { exact: true })
    .fill("2026-12-08");
  await history
    .getByRole("button", { name: "Apply filters", exact: true })
    .click();
  await expect(rows).toHaveCount(2);
  await expect(pager).toContainText("Page 1 of 1");
  expect(new URL(page.url()).searchParams.has("page")).toBe(false);
  await page.reload();
  await expect(
    history.getByRole("combobox", { name: "Status", exact: true }),
  ).toHaveValue("pending");
  await expect(rows).toHaveCount(2);
  await history
    .getByRole("button", { name: "Reset filters", exact: true })
    .click();
  await expect(pager).toContainText("27 transactions");
  const reference = fixtures[4]!.id;
  await history
    .getByLabel("Search transactions", { exact: true })
    .fill(reference.slice(0, 18));
  await history
    .getByRole("button", { name: "Apply filters", exact: true })
    .click();
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText(reference);
  await rows
    .getByRole("link", { name: `View transaction ${reference}`, exact: true })
    .focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(server.url + `/buy-credits/${reference}`);
  await page
    .getByRole("link", { name: "Payment history", exact: true })
    .click();
  await history
    .getByLabel("Search transactions", { exact: true })
    .fill("missing-transaction");
  await history
    .getByRole("button", { name: "Apply filters", exact: true })
    .click();
  await expect(
    history.getByRole("heading", { name: "No matching transactions" }),
  ).toBeVisible();
  await history
    .getByRole("button", { name: "Reset filters", exact: true })
    .click();
  await page.screenshot({
    path: "/tmp/kara-payment-history-player.png",
    fullPage: true,
    animations: "disabled",
  });
  await page
    .locator(".site-actions")
    .getByRole("button", { name: "Switch to dark mode", exact: true })
    .click();
  await page.setViewportSize({ width: 320, height: 950 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await expect(rows.first()).toContainText("Paid");
  await page.screenshot({
    path: "/tmp/kara-payment-history-mobile.png",
    fullPage: true,
    animations: "disabled",
  });
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page
    .locator(".site-actions")
    .getByRole("button", { name: "Switch to light mode", exact: true })
    .click();
  await page.goto(server.url + "/profile");
  await page
    .locator(".profile-foot")
    .getByRole("button", { name: "Sign out", exact: true })
    .click();
  await page.goto(server.url + "/buy-credits/history");
  await expect(
    page.getByRole("heading", { name: "Sign in to view your payment history" }),
  ).toBeVisible();
  await expect(page.getByText(reference, { exact: true })).toHaveCount(0);
  await login(page, "player@local.invalid");
  await expect(rows).toHaveCount(1);
  await expect(pager).toContainText("1 transaction");
  const root = await makePage();
  await login(root, "admin@local.invalid", true, "MidnightAdmin123!");
  await root
    .getByRole("navigation", { name: "Admin", exact: true })
    .getByRole("link", { name: "Payments", exact: true })
    .click();
  const adminHistory = root.getByRole("region", {
    name: "Payment history",
    exact: true,
  });
  await expect(adminHistory).toContainText("28 transactions");
  await adminHistory
    .getByLabel("Search transactions", { exact: true })
    .fill("PLAYER_ZERO@LOCAL.INVALID");
  await adminHistory
    .getByRole("button", { name: "Apply filters", exact: true })
    .click();
  await expect(adminHistory).toContainText("27 transactions");
  await adminHistory
    .getByRole("combobox", { name: "Status", exact: true })
    .selectOption("paid");
  await adminHistory
    .getByRole("combobox", { name: "Payment mode", exact: true })
    .selectOption("live");
  await adminHistory
    .getByRole("button", { name: "Apply filters", exact: true })
    .click();
  await expect(adminHistory.locator("tbody tr")).toHaveCount(1);
  await root.screenshot({
    path: "/tmp/kara-payment-history-admin.png",
    fullPage: true,
    animations: "disabled",
  });
  const details = adminHistory.getByRole("button", {
    name: /^View transaction/,
  });
  await root.setViewportSize({ width: 320, height: 950 });
  expect(
    await root.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await root.screenshot({
    path: "/tmp/kara-payment-history-admin-mobile.png",
    fullPage: true,
    animations: "disabled",
  });
  await root.setViewportSize({ width: 1440, height: 1100 });
  await details.click();
  const dialog = root.getByRole("dialog", {
    name: "Payment details",
    exact: true,
  });
  await expect(dialog).toContainText("player_zero@local.invalid");
  await expect(dialog).toContainText("₱500.29");
  await expect(dialog.getByRole("link")).toHaveCount(0);
  await expect(
    dialog.getByRole("button", { name: "Close", exact: true }),
  ).toBeFocused();
  await root.keyboard.press("Tab");
  await expect(
    dialog.getByRole("button", { name: "Close", exact: true }),
  ).toBeFocused();
  await root.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(details).toBeFocused();
  const headers = { "X-KK-Portal": "admin" };
  const roleResponse = await root.request.post(
    server.url + "/api/admin/roles",
    { headers, data: { name: "Payment reviewer", permissions: [] } },
  );
  expect(roleResponse.status()).toBe(201);
  const { id: roleId } = await roleResponse.json();
  const staffResponse = await root.request.post(
    server.url + "/api/admin/staff",
    {
      headers,
      data: {
        firstName: "Nina",
        lastName: "Reyes",
        email: "browser-payment-reviewer@example.com",
        password: "Orbit23!Delta",
        roleId,
        roomIds: [],
      },
    },
  );
  expect(staffResponse.status()).toBe(201);
  const staff = await makePage();
  await login(
    staff,
    "browser-payment-reviewer@example.com",
    true,
    "Orbit23!Delta",
  );
  await expect(staff).toHaveURL(server.url + "/admin/settings");
  await expect(
    staff.getByRole("link", { name: "Payments", exact: true }),
  ).toHaveCount(0);
  expect((await staff.goto(server.url + "/admin/payments"))!.status()).toBe(
    403,
  );
  const grant = await root.request.put(
    server.url + `/api/admin/roles/${roleId}`,
    {
      headers,
      data: { name: "Payment reviewer", permissions: ["payments.view"] },
    },
  );
  expect(grant.status()).toBe(200);
  await staff.goto(server.url + "/admin");
  await expect(staff).toHaveURL(server.url + "/admin/payments");
  await expect(
    staff.getByRole("region", { name: "Payment history", exact: true }),
  ).toContainText("28 transactions");
  const revoke = await root.request.put(
    server.url + `/api/admin/roles/${roleId}`,
    { headers, data: { name: "Payment reviewer", permissions: [] } },
  );
  expect(revoke.status()).toBe(200);
  await expect(staff).toHaveURL(server.url + "/admin/settings");
  await root.route("**/api/admin/credits/purchases**", (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({
        error: "Payment history temporarily unavailable.",
      }),
    }),
  );
  await adminHistory
    .getByRole("button", { name: "Apply filters", exact: true })
    .click();
  await expect(adminHistory.getByRole("alert")).toContainText(
    "Payment history temporarily unavailable.",
  );
  await root.unroute("**/api/admin/credits/purchases**");
  await adminHistory
    .getByRole("button", { name: "Retry", exact: true })
    .click();
  await expect(adminHistory.locator("tbody tr")).toHaveCount(1);
  expect(errors).toEqual([]);
  console.log(
    "Payment history: player/admin filters, pagination, URL restoration, mobile/dark mode, details, ownership and staff permission changes passed.",
  );
} catch (error) {
  for (const context of browser.contexts()) {
    for (const page of context.pages()) {
      console.error(page.url(), await page.locator("body").ariaSnapshot());
      await page.screenshot({
        path: "/tmp/kara-payment-history-failure.png",
        fullPage: true,
      });
    }
  }
  throw error;
} finally {
  await browser.close();
  await server.stop();
  await db.close();
}
