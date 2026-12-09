import { chromium, expect as baseExpect } from "@playwright/test";
import { existsSync } from "node:fs";
import { startTestServer } from "../helpers/server.ts";
import {
  closePopover,
  myBetRows,
  openHowToPlay,
  placeChip,
  roundLabel,
  sideCard,
} from "../helpers/room.ts";

const server = await startTestServer();
const expect = baseExpect.configure({ timeout: 15000 });
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
try {
  browser = await chromium.launch({
    executablePath:
      process.env.CHROMIUM_PATH ||
      (existsSync("/usr/bin/chromium")
        ? "/usr/bin/chromium"
        : chromium.executablePath()),
    headless: true,
    timeout: 20000,
    args: ["--no-sandbox"],
  });
  // Both portals share a browser, as they do when opened in separate local tabs.
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  context.setDefaultTimeout(15000);
  for (const admin of [true, false]) {
    const response = await context.request.post(server.url + "/api/login", {
      headers: { "X-KK-Portal": admin ? "admin" : "player" },
      data: admin
        ? { email: "admin@local.invalid", password: "MidnightAdmin123!" }
        : { email: "player@local.invalid", password: "MidnightPlayer123!" },
    });
    expect(response.ok()).toBe(true);
  }
  const created = await context.request.post(server.url + "/api/admin/rooms", {
    headers: { "X-KK-Portal": "admin" },
    data: {
      name: "Auto betting regression",
      subtitle: "",
      game_mode: "algorithm",
      duration: 8,
      auto_toss_delay: 5,
      min_players: 1,
    min_bet: 100,
      max_bet: 10000,
    },
  });
  expect(created.status()).toBe(201);
  const id = (await created.json()).id;
  const admin = await context.newPage();
  const player = await context.newPage();
  const errors: string[] = [];
  for (const page of [admin, player])
    page.on("pageerror", (error) => errors.push(error.message));
  await admin.goto(server.url + `/admin/rooms/${id}`);
  await player.goto(server.url + `/rooms/${id}`);
  await admin
    .getByRole("button", { name: "Start auto toss", exact: true })
    .click();
  await expect(player.locator(".toss-result")).toContainText(
    "Betting closes in",
  );
  // A chip on a side is a bet straight away (no confirmation step).
  expect((await placeChip(player, "kara", 10)).status()).toBe(201);
  await expect(await myBetRows(player)).toHaveCount(1);
  await closePopover(player);
  await expect(player.locator(".coin-toss-stage")).toHaveClass(/is-tossing/);
  await expect(player.locator(".toss-result")).toContainText("wins");
  const settled = await context.request.get(server.url + `/api/rooms/${id}`);
  const first = await settled.json();
  expect(first.bets[0].settled).toBe(1);
  expect(first.room.auto_toss).toBe(true);
  expect(errors).toEqual([]);
  console.log(
    "Auto-round bet settled; the next round remains scheduled.",
  );

  // When the toss starts, the side cards stop taking chips.
  await expect(roundLabel(player)).toContainText("002");
  await expect(sideCard(player, "kara", 10)).toBeEnabled();
  await expect(player.locator(".coin-toss-stage")).toHaveClass(/is-tossing/);
  await expect(sideCard(player, "kara", 10)).toBeDisabled();
  await expect(player.locator(".bt-closed")).toBeVisible();
  await openHowToPlay(player);
  await expect(player.getByRole("dialog")).toContainText("Three coins");
  await player.getByRole("button", { name: "Got it", exact: true }).click();
  await expect(player.locator(".toss-result")).toContainText("wins");
  await expect(roundLabel(player)).toContainText("003");

  // Hold a submitted bet until a later auto round is already taking bets.
  let release: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let submitted: { round_number: number } | undefined;
  await player.route(`**/api/rooms/${id}/bets`, async (route) => {
    submitted = route.request().postDataJSON();
    await held;
    await route.continue();
  });
  await sideCard(player, "kara", 10).click();
  await expect.poll(() => submitted?.round_number).toBe(3);
  await openHowToPlay(player);
  await expect(player.getByRole("dialog")).toContainText("Three coins");
  await player.getByRole("button", { name: "Got it", exact: true }).click();
  await expect(roundLabel(player)).toContainText("004", {
    timeout: 20000,
  });
  // The held bet is still in flight.
  await expect(sideCard(player, "kara", 10)).toHaveAttribute("aria-busy", "true");
  const rejected = player.waitForResponse(
    (response) =>
      response.url().endsWith(`/rooms/${id}/bets`) &&
      response.request().method() === "POST",
  );
  release!();
  expect((await rejected).status()).toBe(409);
  await expect(player.locator(".room-panel-bet .form-error")).toContainText("round has ended");
  await expect(await myBetRows(player)).toHaveCount(1);
  await closePopover(player);
  await expect(
    admin.getByRole("button", { name: "Stop auto toss", exact: true }),
  ).toHaveCount(0);
  await expect(
    admin.getByRole("button", { name: "Take a break", exact: true }),
  ).toHaveCount(0);
  await admin.getByRole("button", { name: "Final round", exact: true }).click();
  await admin
    .getByRole("button", { name: "Confirm & continue", exact: true })
    .click();
  expect(errors).toEqual([]);
  await player.screenshot({ path: "/tmp/kara-auto-betting-fixed.png" });
  console.log(
    "Late bets are rejected without blocking tosses or the next betting window.",
  );
} catch (error) {
  for (const context of browser?.contexts() ?? [])
    for (const page of context.pages()) {
      await page
        .screenshot({
          path: `/tmp/kara-auto-betting-${page.url().includes("/admin/") ? "admin" : "player"}-failure.png`,
        })
        .catch(() => {});
      console.log(
        page.url(),
        (
          await page
            .locator("body")
            .innerText()
            .catch(() => "")
        ).slice(-2500),
      );
    }
  console.log(server.output());
  throw error;
} finally {
  await browser?.close();
  await server.stop();
}
