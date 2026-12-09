import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chromium, expect } from "@playwright/test";
import { startTestServer } from "../helpers/server.ts";

const server = await startTestServer();
const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH ||
    (existsSync("/usr/bin/chromium")
      ? "/usr/bin/chromium"
      : chromium.executablePath()),
  headless: true,
  args: ["--no-sandbox"],
});
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
});
context.setDefaultTimeout(15_000);
const page = await context.newPage();
const errors: string[] = [];
page.on("pageerror", (error) => errors.push(error.message));
page.on("console", (message) => {
  if (/hydration/i.test(message.text())) errors.push(message.text());
});

try {
  await page.goto(server.url + "/login?redirect=/profile");
  await page
    .getByRole("link", { name: "Forgot password?", exact: true })
    .click();
  await expect(page).toHaveURL(/\/forgot-password\?redirect=\/profile$/);
  await page.getByLabel("Registered email", { exact: true }).fill("invalid");
  await page
    .getByRole("button", { name: "Send temporary password", exact: true })
    .click();
  await expect(page.getByRole("alert")).toHaveText(
    "Enter a valid email address.",
  );
  await page
    .getByLabel("Registered email", { exact: true })
    .fill("PLAYER@LOCAL.INVALID");
  await page.screenshot({
    path: "/tmp/kara-forgot-password-desktop.png",
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Send temporary password", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText(
    "a temporary password has been requested",
  );
  const temporary = /temporary password (\S+) \(30 minutes\)/.exec(
    server.output(),
  )?.[1];
  assert.ok(temporary);
  await page
    .getByRole("link", { name: "Back to sign in", exact: true })
    .click();
  await page.getByLabel("Email address", { exact: true }).fill("player@local.invalid");
  await page.getByLabel("Password", { exact: true }).fill(temporary);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/reset-password\?redirect=\/profile$/);
  const refreshed = await page.reload();
  assert.ok((await refreshed!.text()).includes("Confirm new password"));
  await expect(page.getByLabel("New password", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("link", {
      name: "Request a new temporary password",
      exact: true,
    }),
  ).toHaveCount(0);
  assert.equal(
    (await context.cookies()).some((cookie) => cookie.name === "kk_session"),
    false,
  );
  assert.equal(
    (await (await context.request.get(server.url + "/api/me")).json()).user,
    null,
  );
  assert.equal(
    (await context.request.get(server.url + "/api/sessions")).status(),
    401,
  );
  const save = page.getByRole("button", {
    name: "Save password & continue",
    exact: true,
  });
  await page.getByLabel("New password", { exact: true }).fill("weakpassword");
  await page
    .getByLabel("Confirm new password", { exact: true })
    .fill("weakpassword");
  await save.click();
  await expect(page.getByRole("alert")).toContainText("uppercase");
  await page.getByLabel("New password", { exact: true }).fill("Orbit23!Delta");
  await save.click();
  await expect(page.getByRole("alert")).toHaveText(
    "The new passwords don’t match.",
  );
  await page.getByLabel("New password", { exact: true }).fill("Orbit23!Alex");
  await page
    .getByLabel("Confirm new password", { exact: true })
    .fill("Orbit23!Alex");
  await save.click();
  await expect(page.getByRole("alert")).toContainText("must not contain");
  await page.setViewportSize({ width: 390, height: 844 });
  await page
    .getByRole("button", { name: "Generate strong password", exact: true })
    .click();
  await expect(page.getByLabel("New password", { exact: true })).toHaveValue(
    /^[A-Za-z0-9!@]{20}$/,
  );
  const generated = await page
    .getByLabel("New password", { exact: true })
    .inputValue();
  assert.equal(generated.length, 20);
  await expect(
    page.getByLabel("Confirm new password", { exact: true }),
  ).toHaveValue(generated);
  await expect(
    page.getByLabel("New password", { exact: true }),
  ).toHaveAttribute("type", "text");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page
    .getByRole("button", { name: "Hide password", exact: true })
    .click();
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
    true,
  );
  await page.screenshot({
    path: "/tmp/kara-reset-password-mobile.png",
    fullPage: true,
  });
  await save.click();
  await expect(page).toHaveURL(server.url + "/profile");
  await expect(
    page.getByRole("heading", { name: "Alex Reyes", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await page.goto(server.url + "/login");
  await page.getByLabel("Email address", { exact: true }).fill("player@local.invalid");
  await page.getByLabel("Password", { exact: true }).fill(generated);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(server.url + "/lobby");
  await page.goto(server.url + "/reset-password");
  await expect(page.getByRole("alert")).toContainText("expired or unavailable");
  await page.goto(server.url + "/admin/login");
  await expect(
    page.getByRole("link", { name: "Forgot password?", exact: true }),
  ).toHaveCount(0);
  assert.deepEqual(errors, []);
  console.log(
    "Password recovery browser checks passed: email request, mandatory change, validation, refresh, redirect, mobile layout and normal login.",
  );
} finally {
  await context.close();
  await browser.close();
  await server.stop();
}
