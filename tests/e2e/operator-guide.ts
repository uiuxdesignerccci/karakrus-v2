import { chromium, expect, type Page } from "@playwright/test";
import { existsSync } from "node:fs";
import { startTestServer } from "../helpers/server.ts";
import { OPERATOR_PERMISSIONS } from "../../shared/utils/permissions.ts";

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
async function signIn(tab: Page, email = "admin@local.invalid") {
  await tab.goto(server.url + "/admin/login");
  await tab.getByLabel("Email address", { exact: true }).fill(email);
  await tab
    .getByLabel("Password", { exact: true })
    .fill(
      email === "admin@local.invalid" ? "MidnightAdmin123!" : "Orbit23!Delta",
    );
  await tab.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(tab).not.toHaveURL(server.url + "/admin/login");
}
async function noOverflow(tab: Page) {
  expect(
    await tab.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
}

try {
  console.log("Checking protected guide access and Super Admin topics…");
  const anonymous = await page();
  await anonymous.goto(server.url + "/admin/guide?topic=staff");
  await expect(anonymous).toHaveURL(server.url + "/admin/login");
  await anonymous.goto(server.url + "/login");
  await anonymous.getByLabel("Email address", { exact: true }).fill("player@local.invalid");
  await anonymous
    .getByLabel("Password", { exact: true })
    .fill("MidnightPlayer123!");
  await anonymous.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(anonymous).toHaveURL(server.url + "/lobby");
  await anonymous.goto(server.url + "/admin/guide");
  await expect(anonymous).toHaveURL(server.url + "/admin/login");

  const root = await page();
  await signIn(root);
  await root.getByRole("link", { name: "Operator Guide", exact: true }).click();
  await expect(root).toHaveTitle("Operator Guide · Kara Krus Admin");
  const topics = root.getByRole("navigation", { name: "Guide topics" });
  await topics
    .getByRole("link", { name: "Staff accounts", exact: true })
    .click();
  await expect(root).toHaveURL(server.url + "/admin/guide?topic=staff");
  await expect(root.getByRole("article")).toContainText(
    "Reset a staff password",
  );
  await root.reload();
  await expect(root.getByRole("article")).toContainText(
    "Review another staff member's sessions",
  );
  await root
    .getByLabel("Search Operator Guide", { exact: true })
    .fill("  wHeP playback  ");
  await expect(topics.getByRole("link")).toHaveCount(1);
  await expect(root.getByRole("article")).toContainText(
    "Video playback and streaming",
  );
  await root
    .getByLabel("Search Operator Guide", { exact: true })
    .fill("no-such-task-9381");
  await expect(
    root.getByText("No matching topics", { exact: true }),
  ).toBeVisible();
  await expect(root.getByRole("article")).toHaveCount(0);
  await root.getByRole("button", { name: "Clear search", exact: true }).click();
  await expect(root.getByRole("article")).toContainText("Staff accounts");
  await root.goto(server.url + "/admin/guide?topic=unknown-topic");
  await expect(
    root.getByText("Topic unavailable", { exact: true }),
  ).toBeVisible();
  await expect(root.getByRole("article")).toContainText("Getting started");
  await root.goto(server.url + "/admin/guide?topic=rounds");
  await root.screenshot({ path: "/tmp/kk-guide-desktop.png", fullPage: true });
  await noOverflow(root);

  console.log("Checking contextual Help, keyboard focus, and navigation…");
  for (const [path, title] of [
    ["/admin", "Overview"],
    ["/admin/rooms", "Rooms and table settings"],
    ["/admin/rooms/1", "Running a round"],
    ["/admin/players", "Player management"],
    ["/admin/staff", "Staff accounts"],
    ["/admin/roles", "Roles and permissions"],
    ["/admin/audit", "Audit trail"],
    ["/admin/sessions", "Platform session history"],
    ["/admin/settings", "Account security and sessions"],
  ]) {
    await root.goto(server.url + path);
    const trigger = root.getByRole("button", {
      name: "Help for this screen",
      exact: true,
    });
    await trigger.focus();
    await root.keyboard.press("Enter");
    const help = root.getByRole("dialog", {
      name: "Operator help",
      exact: true,
    });
    await expect(help).toBeVisible();
    await expect(
      help.getByRole("button", { name: title, exact: true }),
    ).toHaveAttribute("aria-expanded", "true");
    await root.keyboard.press("Escape");
    await expect(help).toHaveCount(0);
    await expect(trigger).toBeFocused();
  }
  await root.goto(server.url + "/admin/rooms/1");
  await root
    .getByRole("button", { name: "Help for this screen", exact: true })
    .click();
  await root
    .getByRole("link", { name: "Read guide: Running a round", exact: true })
    .click();
  await expect(root).toHaveURL(server.url + "/admin/guide?topic=rounds");
  await expect(
    root.getByRole("dialog", { name: "Operator help", exact: true }),
  ).toHaveCount(0);

  const headers = { "X-KK-Portal": "admin" };
  const rolesResponse = await root.request.get(
    server.url + "/api/admin/roles",
    { headers },
  );
  const roles = (await rolesResponse.json()).roles as {
    id: number;
    name: string;
  }[];
  const operatorId = roles.find((role) => role.name === "Operator")!.id;
  async function createRole(name: string, permissions: string[]) {
    const response = await root.request.post(server.url + "/api/admin/roles", {
      headers,
      data: { name, permissions },
    });
    expect(response.status()).toBe(201);
    return (await response.json()).id as number;
  }
  async function createStaff(email: string, roleId: number) {
    const response = await root.request.post(server.url + "/api/admin/staff", {
      headers,
      data: {
        firstName: "Nina",
        lastName: "Reyes",
        email,
        password: "Orbit23!Delta",
        roleId,
        roomIds: [1],
      },
    });
    expect(response.status()).toBe(201);
  }
  await createStaff("guide-operator@example.com", operatorId);
  const emptyId = await createRole("Guide no access", []);
  await createStaff("guide-empty@example.com", emptyId);
  const viewerId = await createRole("Guide viewer", [
    "rooms.view",
    "staff.view",
    "players.view",
    "roles.view",
    "audit.view",
    "settings.view",
  ]);
  await createStaff("guide-viewer@example.com", viewerId);

  console.log(
    "Checking operator and read-only content, including live permission removal…",
  );
  const operator = await page();
  await signIn(operator, "guide-operator@example.com");
  await operator.goto(server.url + "/admin/guide?topic=rounds");
  await expect(operator.getByRole("article")).toContainText(
    "Confirm the result and payouts",
  );
  await expect(
    operator
      .getByRole("navigation", { name: "Guide topics" })
      .getByRole("link", { name: "Staff accounts", exact: true }),
  ).toHaveCount(0);
  // Exercise an interactive control so this tests a live update after hydration.
  await operator
    .getByRole("button", { name: "Help for this screen", exact: true })
    .click();
  await expect(
    operator.getByRole("dialog", { name: "Operator help", exact: true }),
  ).toBeVisible();
  await operator.keyboard.press("Escape");
  await expect(
    operator.getByRole("dialog", { name: "Operator help", exact: true }),
  ).toHaveCount(0);
  const updated = await root.request.put(
    server.url + `/api/admin/roles/${operatorId}`,
    {
      headers,
      data: {
        name: "Operator",
        permissions: OPERATOR_PERMISSIONS.filter(
          (permission) => permission !== "rounds.settle",
        ),
      },
    },
  );
  expect(updated.ok()).toBe(true);
  await expect(
    operator.getByRole("article").getByRole("heading", {
      name: "Confirm the result and payouts",
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(
    operator
      .getByRole("navigation", { name: "Guide topics" })
      .getByRole("link", { name: "Coin detection", exact: true }),
  ).toHaveCount(0);

  const viewer = await page();
  await signIn(viewer, "guide-viewer@example.com");
  await viewer.goto(server.url + "/admin/guide?topic=staff");
  await expect(viewer.getByRole("article")).toContainText("Find an account");
  await expect(viewer.getByRole("article")).not.toContainText(
    "Reset a staff password",
  );
  await viewer
    .getByLabel("Search Operator Guide", { exact: true })
    .fill("Reset a staff password");
  await expect(
    viewer.getByText("No matching topics", { exact: true }),
  ).toBeVisible();
  await viewer.goto(server.url + "/admin/guide?topic=session-history");
  await expect(
    viewer.getByText("Topic unavailable", { exact: true }),
  ).toBeVisible();
  await expect(viewer.getByRole("article")).toContainText("Getting started");

  const empty = await page();
  await signIn(empty, "guide-empty@example.com");
  await empty.goto(server.url + "/admin/guide?topic=staff");
  await expect(
    empty.getByText("Topic unavailable", { exact: true }),
  ).toBeVisible();
  await expect(
    empty.getByRole("navigation", { name: "Guide topics" }).getByRole("link"),
  ).toHaveCount(3);

  console.log("Checking mobile guide and Help panel…");
  await operator.setViewportSize({ width: 390, height: 844 });
  await operator.goto(server.url + "/admin/settings");
  await operator
    .getByRole("button", { name: "Toggle admin navigation", exact: true })
    .click();
  await operator
    .getByRole("link", { name: "Operator Guide", exact: true })
    .click();
  await expect(operator).toHaveURL(server.url + "/admin/guide");
  await expect(operator.getByRole("dialog")).toHaveCount(0);
  await operator
    .getByRole("combobox", { name: "Guide topic", exact: true })
    .click();
  await operator
    .getByRole("option", { name: "Running a round", exact: true })
    .click();
  await expect(operator).toHaveURL(server.url + "/admin/guide?topic=rounds");
  await operator.screenshot({
    path: "/tmp/kk-guide-mobile.png",
    fullPage: true,
  });
  await noOverflow(operator);
  await operator
    .getByRole("button", { name: "Help for this screen", exact: true })
    .click();
  const help = operator.getByRole("dialog", {
    name: "Operator help",
    exact: true,
  });
  await expect(help).toBeVisible();
  const bounds = await help.boundingBox();
  expect(bounds!.width).toBeLessThanOrEqual(390);
  await expect
    .poll(async () => Math.round((await help.boundingBox())!.x))
    .toBe(0);
  await operator.screenshot({
    path: "/tmp/kk-guide-help-mobile.png",
    fullPage: true,
  });
  await noOverflow(operator);
  await help.getByRole("button", { name: "Close", exact: true }).click();
  await expect(help).toHaveCount(0);
  expect(errors).toEqual([]);
  console.log(
    "PASS: guide access, search, deep links, permission filtering, contextual Help, keyboard focus, live updates, and mobile layouts.",
  );
} catch (error) {
  for (const [index, context] of browser.contexts().entries()) {
    const tab = context.pages()[0];
    if (tab)
      await tab.screenshot({
        path: `/tmp/kk-guide-failure-${index}.png`,
        fullPage: true,
      });
  }
  console.log("Browser errors:", errors);
  throw error;
} finally {
  await browser.close();
  await server.stop();
}
