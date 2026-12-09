import { chromium, expect, type Page } from "@playwright/test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { Database } from "../../server/database/index.ts";
import { startTestServer } from "../helpers/server.ts";
import { chip, openBetPanel, sideCard } from "../helpers/room.ts";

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
  tab.on("pageerror", (e) => errors.push(e.message));
  tab.on("console", (m) => {
    if (/hydration/i.test(m.text())) errors.push(m.text());
  });
  return tab;
}
async function login(tab: Page, admin: boolean) {
  await tab.goto(server.url + (admin ? "/admin/login" : "/login"));
  await tab
    .getByLabel("Email address", { exact: true })
    .fill(admin ? "admin@local.invalid" : "player_zero@local.invalid");
  await tab
    .getByPlaceholder("Your password", { exact: true })
    .fill(admin ? "MidnightAdmin123!" : "MidnightPlayer123!");
  await tab.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(tab).toHaveURL(server.url + (admin ? "/admin" : "/lobby"));
}
try {
  const admin = await page(),
    player = await page();
  await login(admin, true);
  await login(player, false);
  const api = async (path: string, body: object) => {
    const response = await admin.request.post(server.url + "/api" + path, {
      headers: { "X-KK-Portal": "admin" },
      data: body,
    });
    expect(response.ok()).toBe(true);
    return response.json();
  };
  const { id } = await api("/admin/rooms", {
    name: "Coins browser",
    subtitle: "",
    duration: 300,
    min_players: 1,
    min_bet: 1000,
    max_bet: 10000,
  });
  await api(`/admin/rooms/${id}/action`, { action: "start" });
  await player.goto(server.url + `/rooms/${id}`);
  const slip = player.getByRole("region", { name: "Bet slip", exact: true });
  const refused = slip.getByText("Not enough coins for that chip.", { exact: true });
  await expect(refused).toHaveCount(0);
  await expect(slip.getByText("Total pool", { exact: true })).toBeVisible();
  await expect(chip(player, 10)).toBeVisible();
  // With no coins, a chip on a side is refused in the panel.
  await sideCard(player, "kara", 10).click();
  await expect(refused).toBeVisible();
  await player.setViewportSize({ width: 390, height: 844 });
  await player.screenshot({
    path: "/tmp/kara-coins-empty-mobile.png",
    fullPage: false,
  });

  await admin.goto(server.url + "/admin/settings");
  await expect(admin.getByLabel("Starting coins", { exact: true })).toHaveValue(
    "1000",
  );
  await admin.getByLabel("Starting coins", { exact: true }).fill("1.001");
  await admin
    .getByRole("button", { name: "Save starting coins", exact: true })
    .click();
  await expect(
    admin.getByText(
      "Enter zero or more coins with at most two decimal places.",
      { exact: true },
    ),
  ).toBeVisible();
  await admin.getByLabel("Starting coins", { exact: true }).fill("12.34");
  await admin
    .getByRole("button", { name: "Save starting coins", exact: true })
    .click();
  await expect(admin.getByRole("status")).toContainText(
    "Starting coins updated for future registrations.",
  );
  await admin.reload();
  await expect(admin.getByLabel("Starting coins", { exact: true })).toHaveValue(
    "12.34",
  );

  await admin.goto(server.url + "/admin/players");
  await admin.getByLabel("Search players", { exact: true }).fill("player_zero");
  await admin
    .getByRole("button", { name: "Filter players", exact: true })
    .click();
  const give = async (amount: string) => {
    await admin
      .getByRole("button", { name: "Give coins to Sam Reyes", exact: true })
      .click();
    const modal = admin.getByRole("dialog", {
      name: "Give coins",
      exact: true,
    });
    await modal.getByLabel("Coins to give", { exact: true }).fill(amount);
    await modal
      .getByRole("button", { name: "Confirm give coins", exact: true })
      .click();
    await expect(modal).toHaveCount(0);
  };
  // The room is on a phone-sized screen now: make sure the bet sheet is open.
  await openBetPanel(player);
  await give("9.99");
  await expect(player.locator(".room-wallet")).toContainText("9.99");
  // 9.99 coins is still short of the 10-coin chip.
  await sideCard(player, "kara", 10).click();
  await expect(refused).toBeVisible();
  await give("0.01");
  await expect(player.locator(".room-wallet")).toContainText("10");
  // A 20-coin chip is more than the balance; 10 fits exactly.
  await chip(player, 20).click();
  await sideCard(player, "kara", 20).click();
  await expect(refused).toBeVisible();
  await chip(player, 10).click();
  const placed = player.waitForResponse(
    (r) => r.url().endsWith(`/rooms/${id}/bets`) && r.request().method() === "POST",
  );
  await sideCard(player, "kara", 10).click();
  expect((await placed).status()).toBe(201);
  await expect(refused).toHaveCount(0);
  await expect(player.locator(".room-wallet")).toContainText("0");
  // Nothing left: the next chip is refused again.
  await sideCard(player, "kara", 10).click();
  await expect(refused).toBeVisible();
  await db.run(
    "UPDATE rooms SET status='closed',closes_at=? WHERE id=?",
    Date.now() - 100,
    id,
  );
  await api(`/admin/rooms/${id}/action`, {
    action: "settle",
    result: "krus",
    round_number: 1,
  });
  await expect(player.locator(".outcome-effect")).toHaveAttribute(
    "data-outcome",
    "loss",
  );
  await expect(player.locator(".room-wallet")).toContainText("0");
  await player
    .getByRole("button", { name: "Dismiss result", exact: true })
    .click();

  await admin
    .getByRole("button", { name: "View details for Sam Reyes", exact: true })
    .click();
  const details = admin.getByRole("dialog", {
    name: "Player: Sam Reyes",
    exact: true,
  });
  await details
    .getByRole("button", { name: "Give coins to Sam Reyes", exact: true })
    .click();
  const modal = admin.getByRole("dialog", { name: "Give coins", exact: true });
  await modal.getByLabel("Coins to give", { exact: true }).fill("25");
  await modal
    .getByRole("button", { name: "Confirm give coins", exact: true })
    .click();
  await expect(modal).toHaveCount(0);
  await expect(details).toContainText("25 coins");
  await details.getByRole("button", { name: "Close", exact: true }).click();
  await player.setViewportSize({ width: 1440, height: 1000 });
  await expect(player.locator(".room-wallet")).toContainText("25");
  await expect(chip(player, 10)).toBeVisible();
  await player.screenshot({
    path: "/tmp/kara-coins-funded-desktop.png",
    fullPage: true,
  });
  expect(errors).toEqual([]);
  console.log(
    "PASS: starting coins, grants from directory/profile, live balance refresh, insufficient balance disables betting, desktop/mobile, and no-winner loss.",
  );
} finally {
  await browser.close();
  await db.close();
  await server.stop();
}
