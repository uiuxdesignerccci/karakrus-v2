import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import {
  chromium,
  expect,
  type BrowserContext,
  type Page,
} from "@playwright/test";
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
function track(context: BrowserContext) {
  context.setDefaultTimeout(15000);
  context.on("page", (page) => {
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (/hydration/i.test(message.text())) errors.push(message.text());
    });
  });
  return context;
}
const context = track(
  await browser.newContext({ viewport: { width: 1440, height: 1000 } }),
);
const page = await context.newPage();
const portals = [
  {
    portal: "player",
    path: "/login",
    field: "Email address",
    identifier: "player@local.invalid",
    password: "MidnightPlayer123!",
    home: "/lobby",
    cookie: "kk_session",
  },
  {
    portal: "admin",
    path: "/admin/login",
    field: "Email address",
    identifier: "admin@local.invalid",
    password: "MidnightAdmin123!",
    home: "/admin",
    cookie: "kk_admin_session",
  },
] as const;
async function visit(tab: Page, path: string) {
  await tab.goto(server.url + path);
  await expect(tab.locator('[data-ready="true"]')).toBeAttached();
}
async function savedIdentifier(portal: string) {
  return page.evaluate(
    (value) => localStorage.getItem("kk-saved-login:" + value),
    portal,
  );
}
async function signOut(tab: Page) {
  await tab.getByRole("button", { name: /^Sign out(?: \(.*\))?$/ }).click();
  await expect(
    tab.getByRole("button", { name: /^Sign out(?: \(.*\))?$/ }),
  ).toHaveCount(0);
}

try {
  for (const details of portals) {
    await visit(page, details.path);
    const identifier = page.getByLabel(details.field, { exact: true });
    const checkbox = page.getByRole("checkbox", {
      name: "Save login info",
      exact: true,
    });
    await expect(identifier).toHaveValue("");
    await expect(checkbox).not.toBeChecked();
    await identifier.fill(details.identifier);
    await page.getByLabel("Password", { exact: true }).fill(details.password);
    await checkbox.focus();
    await page.keyboard.press("Space");
    await expect(checkbox).toBeChecked();
    await expect(checkbox).toHaveAccessibleDescription(
      "Remember your account and stay signed in for 30 days.",
    );
    await page.screenshot({
      path: `/tmp/kk-save-login-${details.portal}-desktop.png`,
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    await expect(checkbox).toBeVisible();
    await page.screenshot({
      path: `/tmp/kk-save-login-${details.portal}-mobile.png`,
      fullPage: true,
    });
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(server.url + details.home);
    assert.equal(await savedIdentifier(details.portal), details.identifier);
    const cookie = (await context.cookies()).find(
      (value) => value.name === details.cookie,
    )!;
    assert.equal(cookie.httpOnly, true);
    assert.equal(cookie.sameSite, "Lax");
    assert.ok(
      Math.abs(cookie.expires * 1000 - Date.now() - 30 * 86400000) < 10000,
    );

    // A new browser context with persisted state models reopening a saved login.
    const resumed = track(
      await browser.newContext({ storageState: await context.storageState() }),
    );
    try {
      const tab = await resumed.newPage();
      await visit(tab, details.home);
      await expect(
        tab.getByRole("button", { name: /^Sign out(?: \(.*\))?$/ }),
      ).toBeVisible();
    } finally {
      await resumed.close();
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    await signOut(page);
    await visit(page, details.path);
    await expect(identifier).toHaveValue(details.identifier);
    await expect(checkbox).toBeChecked();
    await expect(page.getByLabel("Password", { exact: true })).toHaveValue("");
    assert.equal(
      (await context.cookies()).some((value) => value.name === details.cookie),
      false,
    );
  }
  // Each portal keeps its own account name after the other portal signs out.
  for (const details of portals) {
    await visit(page, details.path);
    await expect(page.getByLabel(details.field, { exact: true })).toHaveValue(
      details.identifier,
    );
    await page
      .getByLabel(details.field, { exact: true })
      .fill(details.portal === "player" ? "player_zero@local.invalid" : "other@example.com");
    await page.getByLabel("Password", { exact: true }).fill("wrong-password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText("Incorrect");
    assert.equal(await savedIdentifier(details.portal), details.identifier);
    await page.reload();
    await expect(page.getByLabel(details.field, { exact: true })).toHaveValue(
      details.identifier,
    );
    const checkbox = page.getByRole("checkbox", {
      name: "Save login info",
      exact: true,
    });
    await checkbox.focus();
    await page.keyboard.press("Space");
    await expect(checkbox).not.toBeChecked();
    assert.equal(await savedIdentifier(details.portal), null);
    await page.reload();
    await expect(page.getByLabel(details.field, { exact: true })).toHaveValue(
      "",
    );
    await expect(checkbox).not.toBeChecked();
    await page
      .getByLabel(details.field, { exact: true })
      .fill(details.identifier);
    await page.getByLabel("Password", { exact: true }).fill(details.password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(server.url + details.home);
    assert.equal(
      (await context.cookies()).find((value) => value.name === details.cookie)!
        .expires,
      -1,
    );
    assert.equal(await savedIdentifier(details.portal), null);
    await signOut(page);
  }

  const blocked = track(await browser.newContext());
  try {
    await blocked.addInitScript(() => {
      for (const method of ["getItem", "setItem", "removeItem"] as const) {
        const original = Storage.prototype[method];
        Storage.prototype[method] = function (key: string, value?: string) {
          if (key.startsWith("kk-saved-login:"))
            throw new DOMException("Storage unavailable", "SecurityError");
          return original.call(this, key, value!);
        };
      }
    });
    const tab = await blocked.newPage();
    for (const details of portals) {
      await visit(tab, details.path);
      await tab
        .getByLabel(details.field, { exact: true })
        .fill(details.identifier);
      await tab.getByLabel("Password", { exact: true }).fill(details.password);
      await tab
        .getByRole("checkbox", { name: "Save login info", exact: true })
        .check();
      await tab.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(tab).toHaveURL(server.url + details.home);
      await signOut(tab);
    }
  } finally {
    await blocked.close();
  }
  await visit(page, "/register");
  await expect(
    page.getByRole("checkbox", { name: "Save login info", exact: true }),
  ).toHaveCount(0);
  assert.deepEqual(errors, []);
  console.log(
    "Saved login browser checks passed: both portals, persistent/session cookies, prefill, clearing, failed login, logout, keyboard, mobile and unavailable storage.",
  );
} finally {
  await browser.close();
  await server.stop();
}
