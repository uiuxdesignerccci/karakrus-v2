import { chromium, expect, type Page } from "@playwright/test";
import { existsSync } from "node:fs";
import { startTestServer } from "../helpers/server.ts";
import { staffPasswordError } from "../../shared/utils/staffPassword.ts";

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
const errors: string[] = [];
async function page() {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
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
async function signIn(page: Page, email: string, password: string) {
  await page.goto(server.url + "/admin/login");
  await page.getByLabel("Email address", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}
try {
  console.log(
    "Checking staff creation, generated passwords, and protected Super Admin…",
  );
  const root = await page();
  await signIn(root, "admin@local.invalid", "MidnightAdmin123!");
  await expect(root).toHaveURL(server.url + "/admin");
  await root.getByRole("link", { name: "Staff", exact: true }).click();
  const protectedAccount = root
    .locator("section")
    .filter({ hasText: "admin@local.invalid" });
  await expect(protectedAccount.getByRole("button")).toHaveCount(1);
  await expect(
    protectedAccount.getByRole("button", { name: "Sessions", exact: true }),
  ).toBeVisible();
  await root
    .getByRole("button", { name: "Create staff account", exact: true })
    .click();
  let dialog = root.getByRole("dialog");
  await dialog.getByLabel("First name", { exact: true }).fill("Nina");
  await dialog.getByLabel("Last name", { exact: true }).fill("Reyes");
  await dialog
    .getByLabel("Email address", { exact: true })
    .fill("browser-operator@example.com");
  await dialog.getByRole("combobox", { name: "Role", exact: true }).click();
  await root.getByRole("option", { name: "Operator", exact: true }).click();
  await dialog
    .getByRole("checkbox", { name: "The Golden Room", exact: true })
    .check();
  await dialog.getByLabel("Password", { exact: true }).fill("weak-password");
  await dialog
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await expect(dialog).toContainText("uppercase");
  await dialog
    .getByRole("button", { name: "Generate strong password", exact: true })
    .click();
  const generated = await dialog
    .getByLabel("Password", { exact: true })
    .inputValue();
  expect(
    staffPasswordError({
      firstName: "Nina",
      lastName: "Reyes",
      password: generated,
    }),
  ).toBeUndefined();
  await dialog
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  let person = root
    .locator("section")
    .filter({ hasText: "browser-operator@example.com" });
  await expect(person).toContainText("1 assigned rooms");
  await root.screenshot({
    path: "/tmp/kk-rbac-staff-desktop.png",
    fullPage: true,
  });

  console.log("Checking operator room scope, controls, and denied navigation…");
  const operator = await page();
  await signIn(operator, "browser-operator@example.com", generated);
  await expect(operator).toHaveURL(server.url + "/admin/rooms");
  await expect(
    operator.getByRole("link", { name: "Staff", exact: true }),
  ).toHaveCount(0);
  await expect(
    operator.getByText("Midnight Club", { exact: true }),
  ).toHaveCount(0);
  await operator.getByText("The Golden Room", { exact: true }).click();
  await expect(operator).toHaveURL(server.url + "/admin/rooms/1");
  await expect(
    operator.getByRole("button", { name: "Start betting", exact: true }),
  ).toBeVisible();
  await expect(
    operator.getByRole("button", { name: "Edit settings", exact: true }),
  ).toHaveCount(0);
  await expect(
    operator.getByRole("button", {
      name: "Save streaming settings",
      exact: true,
    }),
  ).toHaveCount(0);
  await operator.goto(server.url + "/admin/rooms/2");
  await expect(
    operator.getByRole("heading", { name: "Access denied", exact: true }),
  ).toBeVisible();
  await operator.goto(server.url + "/admin/rooms/1");

  console.log("Checking custom roles and immediate permission changes…");
  await root.getByRole("link", { name: "Roles", exact: true }).click();
  await root.getByRole("button", { name: "Create role", exact: true }).click();
  dialog = root.getByRole("dialog");
  await dialog.getByLabel("Role name", { exact: true }).fill("Observer");
  await dialog
    .getByRole("checkbox", { name: "View assigned rooms", exact: true })
    .check();
  await dialog
    .getByRole("checkbox", { name: "Read room chat", exact: true })
    .check();
  await dialog
    .getByRole("checkbox", { name: "Edit player stream", exact: true })
    .check();
  await dialog.getByRole("button", { name: "Save role", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(
    root.getByRole("heading", { name: "Observer", exact: true }),
  ).toBeVisible();
  await root.screenshot({
    path: "/tmp/kk-rbac-roles-desktop.png",
    fullPage: true,
  });
  await root.getByRole("link", { name: "Staff", exact: true }).click();
  person = root
    .locator("section")
    .filter({ hasText: "browser-operator@example.com" });
  await person
    .getByRole("button", { name: "Change role", exact: true })
    .click();
  dialog = root.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Role", exact: true }).click();
  await root.getByRole("option", { name: "Observer", exact: true }).click();
  await dialog
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await expect(
    operator.getByRole("button", { name: "Start betting", exact: true }),
  ).toHaveCount(0);
  await expect(operator.getByLabel("Message", { exact: true })).toHaveCount(0);
  await expect(
    operator.getByRole("heading", { name: "Room chat", exact: true }),
  ).toBeVisible();
  await operator
    .getByRole("button", { name: "Edit settings", exact: true })
    .click();
  await expect(operator.getByLabel("Room name", { exact: true })).toHaveCount(
    0,
  );
  await expect(
    operator.getByRole("heading", { name: "Coin-toss streaming", exact: true }),
  ).toBeVisible();
  await expect(
    operator.getByRole("heading", { name: "Staff streaming", exact: true }),
  ).toHaveCount(0);
  await operator
    .getByRole("dialog")
    .getByRole("button", { name: "Close", exact: true })
    .click();
  await person
    .getByRole("button", { name: "Assign rooms", exact: true })
    .click();
  dialog = root.getByRole("dialog");
  await dialog
    .getByRole("checkbox", { name: "The Golden Room", exact: true })
    .uncheck();
  await dialog
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await expect(operator).toHaveURL(server.url + "/admin/rooms");
  await expect(
    operator.getByText("The Golden Room", { exact: true }),
  ).toHaveCount(0);

  console.log("Checking mobile layouts and password reset…");
  await root.setViewportSize({ width: 390, height: 844 });
  await root.screenshot({
    path: "/tmp/kk-rbac-staff-mobile.png",
    fullPage: true,
  });
  expect(
    await root.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
  await person
    .getByRole("button", { name: "Reset password", exact: true })
    .click();
  dialog = root.getByRole("dialog");
  await dialog
    .getByRole("button", { name: "Generate strong password", exact: true })
    .click();
  const reset = await dialog
    .getByLabel("Password", { exact: true })
    .inputValue();
  await dialog
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await expect(operator).toHaveURL(server.url + "/admin/login");
  await signIn(operator, "browser-operator@example.com", reset);
  await expect(operator).toHaveURL(server.url + "/admin/rooms");
  await operator.goto(server.url + "/admin/settings");
  await expect(
    operator.getByRole("heading", { name: "Account security", exact: true }),
  ).toBeVisible();
  await expect(
    operator.getByRole("heading", { name: "Club announcement", exact: true }),
  ).toHaveCount(0);
  await expect(
    operator.getByRole("button", {
      name: "Generate strong password",
      exact: true,
    }),
  ).toBeVisible();
  expect(errors).toEqual([]);
  console.log(
    "PASS: staff creation, password generation/reset, custom roles, protected Super Admin, room assignments, live access removal, desktop/mobile UI. No browser errors.",
  );
} catch (error) {
  for (const [index, context] of browser.contexts().entries()) {
    const page = context.pages()[0];
    if (page) {
      await page.screenshot({
        path: `/tmp/kk-rbac-failure-${index}.png`,
        fullPage: true,
      });
      console.log(await page.locator("body").ariaSnapshot());
    }
  }
  console.log("Browser errors:", errors);
  throw error;
} finally {
  await browser.close();
  await server.stop();
}
