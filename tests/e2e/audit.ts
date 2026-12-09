import { chromium, expect, type Page } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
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
async function page() {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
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
async function signIn(tab: Page, email: string, password: string) {
  await tab.goto(server.url + "/admin/login");
  await tab.getByLabel("Email address", { exact: true }).fill(email);
  await tab.getByLabel("Password", { exact: true }).fill(password);
  await tab.getByRole("button", { name: "Sign in", exact: true }).click();
}
try {
  const root = await page();
  await signIn(root, "admin@local.invalid", "MidnightAdmin123!");
  await expect(root).toHaveURL(server.url + "/admin");
  const roleResponse = await root
    .context()
    .request.post(server.url + "/api/admin/roles", {
      headers: { "X-KK-Portal": "admin" },
      data: { name: "Audit Reader", permissions: ["audit.view"] },
    });
  const roleId = (await roleResponse.json()).id;
  const created = await root
    .context()
    .request.post(server.url + "/api/admin/staff", {
      headers: { "X-KK-Portal": "admin" },
      data: {
        firstName: "Ari",
        lastName: "Santos",
        email: "audit-browser@example.com",
        password: "Orbit23!Delta",
        roleId,
        roomIds: [1],
      },
    });
  expect(created.status()).toBe(201);
  const start = Date.parse("2025-06-15T00:00:00+08:00");
  for (let i = 0; i < 42; i++)
    await db.run(
      "INSERT INTO audit(admin_id,room_id,action,created,outcome,actor_name,actor_kind) VALUES(NULL,1,?,?,?,'Audit Browser Operator','staff')",
      `Browser audit fixture ${i}`,
      start + i,
      i % 2 ? "failure" : "success",
    );
  await root.reload();
  const preview = root.getByRole("region", {
    name: "Recent audit activity",
    exact: true,
  });
  await expect(preview.getByRole("article")).toHaveCount(10);
  await expect(
    preview.getByRole("button", { name: "Load more", exact: true }),
  ).toHaveCount(0);
  await preview
    .getByRole("link", { name: "View audit trail", exact: true })
    .click();
  await expect(root).toHaveURL(server.url + "/admin/audit");
  const records = root.getByRole("region", {
    name: "Audit records",
    exact: true,
  });
  await expect(records.getByRole("article")).toHaveCount(10);
  const first = await records
    .getByRole("article")
    .first()
    .locator("strong")
    .innerText();
  await records.getByRole("button", { name: "Next page", exact: true }).click();
  await expect(
    records.getByRole("article").first().locator("strong"),
  ).not.toHaveText(first);
  const viewer = await page();
  await signIn(viewer, "audit-browser@example.com", "Orbit23!Delta");
  await expect(viewer).toHaveURL(server.url + "/admin/audit");
  await expect(
    viewer.getByRole("button", { name: "Export CSV", exact: true }),
  ).toHaveCount(0);
  const forbidden = await viewer
    .context()
    .request.get(server.url + "/api/admin/audit/export", {
      headers: { "X-KK-Portal": "admin" },
    });
  expect(forbidden.status()).toBe(403);
  await viewer
    .getByLabel("Search activity", { exact: true })
    .fill("Browser audit fixture");
  await viewer.getByRole("combobox", { name: "Outcome", exact: true }).click();
  await viewer.getByRole("option", { name: "Failed", exact: true }).click();
  await viewer.getByRole("combobox", { name: "Room", exact: true }).click();
  await viewer
    .getByRole("option", { name: "The Golden Room", exact: true })
    .click();
  await viewer
    .getByRole("combobox", { name: "Actor type", exact: true })
    .click();
  await viewer.getByRole("option", { name: "Staff", exact: true }).click();
  await viewer.getByLabel("From date", { exact: true }).fill("2025-06-15");
  await viewer.getByLabel("To date", { exact: true }).fill("2025-06-15");
  await viewer
    .getByRole("button", { name: "Apply filters", exact: true })
    .click();
  await expect(
    viewer.getByText("21 records · 10 per page", { exact: true }),
  ).toBeVisible();
  await expect(viewer.getByRole("article")).toHaveCount(10);
  await root.getByRole("link", { name: "Roles", exact: true }).click();
  const roleCard = root.locator("section").filter({
    has: root.getByRole("heading", { name: "Audit Reader", exact: true }),
  });
  await roleCard
    .getByRole("button", { name: "Edit role", exact: true })
    .click();
  await root
    .getByRole("dialog")
    .getByRole("checkbox", { name: "Export audit trail", exact: true })
    .check();
  await root
    .getByRole("dialog")
    .getByRole("button", { name: "Save role", exact: true })
    .click();
  await expect(root.getByRole("dialog")).toHaveCount(0);
  await expect(
    viewer.getByRole("button", { name: "Export CSV", exact: true }),
  ).toBeVisible();
  const downloadPromise = viewer.waitForEvent("download");
  await viewer.getByRole("button", { name: "Export CSV", exact: true }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^audit-trail-.*\.csv$/);
  await download.saveAs("/tmp/kk-audit-filtered.csv");
  const csv = readFileSync("/tmp/kk-audit-filtered.csv", "utf8");
  expect([...csv.matchAll(/^"\d+",/gm)].length).toBe(21);
  expect(csv).toContain("Browser audit fixture 41");
  expect(csv).not.toContain('"Browser audit fixture 0"');
  await viewer.screenshot({
    path: "/tmp/kk-audit-page-desktop.png",
    fullPage: true,
  });
  await viewer.setViewportSize({ width: 390, height: 844 });
  expect(
    await viewer.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
  await viewer.screenshot({
    path: "/tmp/kk-audit-page-mobile.png",
    fullPage: true,
  });
  await viewer
    .getByRole("button", { name: "Reset filters", exact: true })
    .click();
  await expect(
    viewer.getByLabel("Search activity", { exact: true }),
  ).toHaveValue("");
  expect(errors).toEqual([]);
  console.log(
    "Audit preview limit, dedicated page, pagination, filters, export permission, CSV download and mobile layout passed.",
  );
} catch (error) {
  for (const context of browser.contexts())
    for (const tab of context.pages())
      if (tab.url().includes("/admin/audit")) {
        console.log(await tab.getByRole("main").ariaSnapshot());
        await tab.screenshot({
          path: "/tmp/kk-audit-browser-failure.png",
          fullPage: true,
        });
      }
  throw error;
} finally {
  await browser.close();
  await db.close();
  await server.stop();
}
