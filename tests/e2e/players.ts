import { chromium, expect, type Page } from "@playwright/test";
import { existsSync } from "node:fs";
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
async function signIn(tab: Page, admin = true, email = "admin@local.invalid") {
  await tab.goto(server.url + (admin ? "/admin/login" : "/login"));
  await tab
    .getByLabel("Email address", { exact: true })
    .fill(admin ? email : "player@local.invalid");
  await tab
    .getByLabel("Password", { exact: true })
    .fill(
      admin
        ? email === "admin@local.invalid"
          ? "MidnightAdmin123!"
          : "Orbit23!Delta"
        : "MidnightPlayer123!",
    );
  await tab.getByRole("button", { name: "Sign in", exact: true }).click();
}
try {
  for (let n = 0; n < 27; n++)
    await db.run(
      "INSERT INTO users(username,password,first_name,last_name,birthdate,email,verified,active) VALUES(?,'unused','Browser',?,'1995-01-01',?,?,?)",
      `browser_${n}`,
      `Player ${n}`,
      `browser${n}@example.com`,
      n % 2,
      n === 26 ? 0 : 1,
    );
  const player = await page();
  await signIn(player, false);
  await expect(player).toHaveURL(server.url + "/lobby");
  const root = await page();
  await signIn(root);
  await expect(root).toHaveURL(server.url + "/admin");
  await root.getByRole("link", { name: "Players", exact: true }).click();
  await expect(root).toHaveURL(server.url + "/admin/players");
  await expect(root.locator("tbody tr")).toHaveCount(25);
  await root.getByRole("button", { name: "Next", exact: true }).click();
  await expect(root.locator("tbody tr")).toHaveCount(3);
  await root
    .getByLabel("Search players", { exact: true })
    .fill("player@local.invalid");
  await root
    .getByRole("button", { name: "Filter players", exact: true })
    .click();
  await expect(root.locator("tbody tr")).toHaveCount(1);
  await root
    .getByRole("button", { name: "View details for Alex Reyes", exact: true })
    .click();
  let details = root.getByRole("dialog", {
    name: "Player: Alex Reyes",
    exact: true,
  });
  await expect(
    details.getByText("player@local.invalid", { exact: true }),
  ).toBeVisible();
  await expect(details.locator("input")).toHaveCount(0);
  await details.getByRole("tab", { name: "Sessions", exact: true }).click();
  await expect(
    details.getByRole("heading", { name: "Active session", exact: true }),
  ).toBeVisible();
  await details
    .getByRole("button", { name: "End session", exact: true })
    .click();
  await root
    .getByRole("button", { name: "Confirm end session", exact: true })
    .click();
  await expect(
    details.getByText("No active session.", { exact: true }),
  ).toBeVisible();
  await details.getByRole("tab", { name: "Activities", exact: true }).click();
  await expect(
    details.getByText("Ended player session", { exact: true }),
  ).toBeVisible();
  await expect(
    details.getByText("Signed in", { exact: true }),
  ).toBeVisible();
  await details.getByRole("combobox", { name: "Activity type", exact: true }).selectOption("account");
  await expect(
    details.getByText("Signed in", { exact: true }),
  ).toHaveCount(0);
  await expect(
    details.getByText("Ended player session", { exact: true }),
  ).toBeVisible();
  await root.screenshot({
    path: "/tmp/kk-players-activities.png",
    fullPage: true,
  });
  await details.getByRole("button", { name: "Close", exact: true }).click();
  await expect(details).toHaveCount(0);
  await signIn(player, false);
  await expect(player).toHaveURL(server.url + "/lobby");
  await root.getByRole("button", { name: "Block Alex Reyes", exact: true }).click();
  await root.getByRole("dialog").getByRole("button", { name: "Cancel", exact: true }).focus();
  await root.keyboard.press("Escape");
  await expect(
    root.getByRole("dialog", { name: "Block player?", exact: true }),
  ).toHaveCount(0);
  await root.getByRole("button", { name: "Block Alex Reyes", exact: true }).click();
  await root
    .getByRole("button", { name: "Confirm block", exact: true })
    .click();
  await expect(
    root.getByText("Player blocked and signed out.", { exact: true }),
  ).toBeVisible();
  await expect(root.locator("tbody tr")).toHaveCount(0);
  await root.getByRole("tab", { name: /Blocked players/ }).click();
  await expect(
    root.getByRole("button", { name: "Unblock Alex Reyes", exact: true }),
  ).toBeVisible();
  await player.reload();
  await expect(
    player.getByRole("button", { name: "Sign out", exact: true }),
  ).toHaveCount(0);
  await signIn(player, false);
  await expect(player.getByRole("alert")).toContainText(
    "Your account is blocked.",
  );
  await root
    .getByRole("button", { name: "View details for Alex Reyes", exact: true })
    .click();
  details = root.getByRole("dialog", { name: "Player: Alex Reyes", exact: true });
  await details
    .getByRole("button", { name: "Unblock Alex Reyes", exact: true })
    .click();
  await root
    .getByRole("button", { name: "Confirm unblock", exact: true })
    .click();
  await expect(details.getByText("Active", { exact: true })).toBeVisible();
  await details.getByRole("button", { name: "Close", exact: true }).click();
  await root.getByRole("tab", { name: /Active players/ }).click();
  await signIn(player, false);
  await expect(player).toHaveURL(server.url + "/lobby");
  await expect(
    root.getByRole("button", { name: "View details for Alex Reyes", exact: true }),
  ).toBeVisible();
  await root
    .getByRole("button", { name: "Reset filters", exact: true })
    .click();
  await root.getByRole("combobox", { name: "Verification", exact: true }).selectOption("false");
  await root
    .getByRole("button", { name: "Filter players", exact: true })
    .click();
  await expect(root.locator("tbody tr")).toHaveCount(13);
  await root.screenshot({
    path: "/tmp/kk-players-desktop.png",
    fullPage: true,
  });
  await root.setViewportSize({ width: 390, height: 844 });
  await root.screenshot({ path: "/tmp/kk-players-mobile.png", fullPage: true });
  expect(
    await root.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);

  const headers = { "X-KK-Portal": "admin" };
  const role = await root
    .context()
    .request.post(server.url + "/api/admin/roles", {
      headers,
      data: { name: "Player Viewer", permissions: ["players.view"] },
    });
  const roleId = (await role.json()).id;
  const staff = await root
    .context()
    .request.post(server.url + "/api/admin/staff", {
      headers,
      data: {
        firstName: "Nina",
        lastName: "Reyes",
        email: "players-browser@example.com",
        password: "Orbit23!Delta",
        roleId,
        roomIds: [],
      },
    });
  expect(staff.status()).toBe(201);
  const viewer = await page(true);
  await signIn(viewer, true, "players-browser@example.com");
  await expect(viewer).toHaveURL(server.url + "/admin/players");
  await viewer
    .getByLabel("Search players", { exact: true })
    .fill("player@local.invalid");
  await viewer
    .getByRole("button", { name: "Filter players", exact: true })
    .click();
  await expect(
    viewer.getByRole("button", { name: "Block Alex Reyes", exact: true }),
  ).toHaveCount(0);
  await viewer
    .getByRole("button", { name: "View details for Alex Reyes", exact: true })
    .click();
  const readOnly = viewer.getByRole("dialog", {
    name: "Player: Alex Reyes",
    exact: true,
  });
  await expect(
    readOnly.getByRole("button", { name: "Block Alex Reyes", exact: true }),
  ).toHaveCount(0);
  await readOnly.getByRole("tab", { name: "Sessions", exact: true }).click();
  await expect(
    readOnly.getByRole("heading", { name: "Session history", exact: true }),
  ).toBeVisible();
  await expect(
    readOnly.getByRole("button", { name: "End session", exact: true }),
  ).toHaveCount(0);
  expect(
    await viewer.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  expect(errors).toEqual([]);
  console.log("Players browser checks passed.");
} finally {
  await browser.close();
  await db.close();
  await server.stop();
}
