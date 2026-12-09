import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { chromium, expect, type Page } from "@playwright/test";
import { Database } from "../../server/database/index.ts";
import { startTestServer } from "../helpers/server.ts";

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
const context = await browser.newContext({
  viewport: { width: 1280, height: 900 },
});
context.on("page", (page) => {
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (/hydration/i.test(message.text())) errors.push(message.text());
  });
});
const page = await context.newPage();
page.setDefaultTimeout(15000);
const digit = (index: number) =>
  page.getByLabel(`Digit ${index} of 6`, { exact: true });
async function visit(path: string) {
  await page.goto(server.url + path);
  await expect(page.locator('[data-ready="true"]')).toBeAttached();
}
async function pin() {
  const matches = [
    ...server.output().matchAll(/player@local.invalid: sign-in PIN (\d{6})/g),
  ];
  assert.ok(matches.length, server.output());
  return matches.at(-1)![1]!;
}
async function values() {
  return page
    .locator(".pin-boxes input")
    .evaluateAll((inputs) =>
      inputs.map((input) => (input as HTMLInputElement).value).join(""),
    );
}
async function paste(tab: Page, index: number, text: string) {
  await tab.getByLabel(`Digit ${index} of 6`).evaluate((input, value) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text", value);
    input.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData,
        bubbles: true,
        cancelable: true,
      }),
    );
  }, text);
}
try {
  await visit("/login?redirect=/profile");
  await page.evaluate(() =>
    localStorage.setItem("kk-saved-login:player", "legacy_handle"),
  );
  await page.reload();
  await expect(page.getByLabel("Email address", { exact: true })).toHaveValue(
    "",
  );
  assert.equal(
    await page.evaluate(() => localStorage.getItem("kk-saved-login:player")),
    null,
  );
  await expect(page.getByLabel("Username", { exact: true })).toHaveCount(0);
  await page
    .getByRole("button", { name: "Sign in with a one-time PIN", exact: true })
    .click();
  await expect(page.getByLabel("Password", { exact: true })).toHaveCount(0);
  await page
    .getByLabel("Email address", { exact: true })
    .fill("missing@example.com");
  await page.getByRole("button", { name: "Send PIN", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "No player account is registered with this email.",
  );
  await expect(page.locator(".pin-boxes input")).toHaveCount(0);
  await expect(page.getByLabel("Email address", { exact: true })).toHaveValue(
    "missing@example.com",
  );
  await page
    .getByLabel("Email address", { exact: true })
    .fill("player@local.invalid");
  await page
    .getByRole("checkbox", { name: "Save login info", exact: true })
    .check();
  await page.getByRole("button", { name: "Send PIN", exact: true }).click();
  await expect(page.locator(".pin-boxes input")).toHaveCount(6);
  await expect(digit(1)).toBeFocused();
  await expect(digit(1)).toHaveAttribute("autocomplete", "one-time-code");
  await expect(page.getByRole("button", { name: /Resend in/ })).toBeDisabled();
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Enter the 6-digit code.",
  );
  await digit(1).press("1");
  await expect(digit(2)).toBeFocused();
  await digit(2).press("x");
  await expect(digit(2)).toHaveValue("");
  await digit(2).press("2");
  await digit(3).press("Backspace");
  await expect(digit(2)).toBeFocused();
  await expect(digit(2)).toHaveValue("");
  await digit(2).press("ArrowLeft");
  await expect(digit(1)).toBeFocused();
  await digit(1).press("ArrowRight");
  await expect(digit(2)).toBeFocused();
  await paste(page, 2, "123 456");
  assert.equal(await values(), "123456");
  await digit(3).press("Delete");
  await expect(digit(3)).toHaveValue("");
  await expect(digit(4)).toHaveValue("4");
  await digit(3).press("9");
  assert.equal(await values(), "129456");
  // A mobile autofill event may insert all digits into one input.
  const code = await pin();
  await digit(1).fill(code);
  assert.equal(await values(), code);
  await page.setViewportSize({ width: 320, height: 740 });
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
  );
  await page.screenshot({
    path: "/tmp/kk-email-pin-mobile.png",
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Switch to dark mode", exact: true })
    .click();
  await page.screenshot({
    path: "/tmp/kk-email-pin-mobile-dark.png",
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Switch to light mode", exact: true })
    .click();
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(server.url + "/profile");
  await expect(
    page.getByText("player@local.invalid", { exact: true }),
  ).toHaveCount(0); // Email is in a private input.
  await expect(page.getByLabel("Email", { exact: true })).toHaveValue(
    "player@local.invalid",
  );
  await expect(page.getByLabel("Username", { exact: true })).toHaveCount(0);
  const cookie = (await context.cookies()).find(
    (cookie) => cookie.name === "kk_session",
  )!;
  assert.ok(cookie.expires > Date.now() / 1000 + 29 * 86400);
  assert.equal(
    await page.evaluate(() => localStorage.getItem("kk-saved-login:player")),
    "player@local.invalid",
  );
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await visit("/login");
  await expect(page.getByLabel("Email address", { exact: true })).toHaveValue(
    "player@local.invalid",
  );
  await page
    .getByRole("button", { name: "Sign in with a one-time PIN", exact: true })
    .click();
  await page.getByRole("button", { name: "Send PIN", exact: true }).click();
  await expect(digit(1)).toBeVisible();
  await page.clock.install();
  await db.run("UPDATE otps SET sent=0");
  await page.clock.fastForward(61000);
  await page.getByRole("button", { name: "Resend PIN", exact: true }).click();
  await expect(page.getByRole("button", { name: /Resend in/ })).toBeDisabled();
  await expect(digit(1)).toHaveValue("");
  await page
    .getByRole("button", { name: "Change email or sign-in method" })
    .click();
  await page
    .getByRole("button", { name: "Sign in with a password", exact: true })
    .click();
  await expect(page.getByLabel("Password", { exact: true })).toBeVisible();
  await expect(page.locator(".pin-boxes input")).toHaveCount(0);

  await visit("/register");
  await expect(page.getByLabel("Username", { exact: true })).toHaveCount(0);
  await expect(
    page.getByRole("button", {
      name: "Sign in with a one-time PIN",
      exact: true,
    }),
  ).toHaveCount(0);
  await page.getByLabel("First name", { exact: true }).fill("Mia");
  await page.getByLabel("Last name", { exact: true }).fill("Cruz");
  await page
    .getByLabel("Birthdate · 18 years or older", { exact: true })
    .fill("1990-01-01");
  await page
    .getByLabel("Email address", { exact: true })
    .fill("pin-browser@example.com");
  await page.getByLabel("Password", { exact: true }).fill("Orbit23!Delta");
  await page.getByRole("checkbox", { name: "I am 18 or older." }).check();
  await page
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await expect(page.locator(".pin-boxes input")).toHaveCount(6);
  const registrationCode =
    /pin-browser@example.com: verification code (\d{6})/.exec(
      server.output(),
    )![1]!;
  await digit(1).fill(registrationCode);
  await page
    .getByRole("button", { name: "Verify & enter", exact: true })
    .click();
  await expect(page).toHaveURL(server.url + "/lobby");
  await visit("/admin/login");
  await expect(
    page.getByRole("button", {
      name: "Sign in with a one-time PIN",
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(page.getByLabel("Email address", { exact: true })).toBeVisible();
  assert.deepEqual(errors, []);
  console.log(
    "PASS: email-only accounts, six PIN boxes, keyboard/paste/autofill, mobile layout, saved login, resend, switching methods, registration and staff portal.",
  );
} finally {
  await browser.close();
  await db.close();
  await server.stop();
}
