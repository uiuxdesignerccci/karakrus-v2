import { chromium, expect as baseExpect, type Page } from "@playwright/test";
import { existsSync } from "node:fs";
import { startTestServer } from "../helpers/server.ts";
import {
  chip,
  closePopover,
  myBetRows,
  openHowToPlay,
  placeChip,
  sideCard,
  slip,
  yourBet,
} from "../helpers/room.ts";

/**
 * The player room: the video fills the screen; the bet slip (with
 * room chat under it) sits on the right and hides into a corner launcher;
 * history and game info open as popovers. Phones switch between a watch mode
 * (video + optional floating chat) and a bet mode (video above a bet sheet).
 */
const server = await startTestServer();
const expect = baseExpect.configure({ timeout: 10000 });
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
const errors: string[] = [];

/** Nothing on the page scrolls sideways, and the room fills the viewport. */
async function fits(page: Page) {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBe(true);
  const room = await page.locator(".room-view").boundingBox();
  const viewport = page.viewportSize()!;
  expect(Math.round(room!.width)).toBe(viewport.width);
  expect(Math.round(room!.y + room!.height)).toBe(viewport.height);
}
const balance = (page: Page) => page.locator(".room-wallet b");
/** Waits for a slide-in animation to finish before measuring a box. */
const settled = (page: Page, selector: string) =>
  page.waitForFunction(
    (sel) => document.querySelector(sel)!.getAnimations().every((a) => a.playState === "finished"),
    selector,
  );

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
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  context.setDefaultTimeout(10000);
  // Exercise the in-page fullscreen fallback (headless has no real fullscreen).
  await context.addInitScript(() => {
    Object.defineProperty(Element.prototype, "requestFullscreen", {
      value: undefined,
      configurable: true,
    });
  });
  for (const admin of [true, false]) {
    const response = await context.request.post(server.url + "/api/login", {
      headers: { "X-KK-Portal": admin ? "admin" : "player" },
      data: admin
        ? { email: "admin@local.invalid", password: "MidnightAdmin123!" }
        : { email: "player@local.invalid", password: "MidnightPlayer123!" },
    });
    expect(response.ok()).toBe(true);
  }
  const adminApi = async (path: string, data: object) => {
    const response = await context.request.post(server.url + "/api" + path, {
      headers: { "X-KK-Portal": "admin" },
      data,
    });
    expect(response.ok()).toBe(true);
    return response.json();
  };
  const { id } = await adminApi("/admin/rooms", {
    name: "Layout table",
    subtitle: "",
    duration: 300,
    min_players: 1,
    min_bet: 1000,
    max_bet: 100000,
  });
  const idle = await adminApi("/admin/rooms", {
    name: "Idle table",
    subtitle: "",
    duration: 300,
    min_players: 1,
    min_bet: 1000,
    max_bet: 100000,
  });
  await adminApi(`/admin/rooms/${id}/action`, { action: "start" });

  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  let eventConnections = 0;
  page.on("request", (request) => {
    if (request.url().includes("/api/events?")) eventConnections++;
  });

  // ---------- desktop: full-screen video, panel on the right ----------
  await page.goto(server.url + `/rooms/${id}`);
  await expect(page.locator(".site-header")).toBeHidden();
  await expect(page.locator(".site-footer")).toBeHidden();
  await fits(page);
  const stage = await page.locator(".room-stage").boundingBox();
  expect(stage!.width).toBe(1440);
  await expect(page.locator(".room-panel")).toBeVisible();
  await expect(slip(page).getByText("Total pool", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Coin balance: 1,000 coins/ })).toBeVisible();
  await expect(page.getByRole("link", { name: "Back to lobby", exact: true })).toHaveAttribute("href", "/lobby");
  await expect(page.locator(".room-id-meta")).toContainText("Round 001");
  // Panel keeps 20px from the right and bottom edges (once it has slid in).
  await settled(page, ".room-panel");
  const panel = await page.locator(".room-panel").boundingBox();
  expect(Math.round(1440 - (panel!.x + panel!.width))).toBe(20);
  expect(Math.round(900 - (panel!.y + panel!.height))).toBe(20);

  // Chat is under the bets; a draft survives hiding and showing the panel.
  const chatBox = page.getByRole("textbox", { name: "Message", exact: true });
  await chatBox.fill("Draft that must survive");
  const connections = eventConnections;
  await expect(page.locator(".room-panel-head h2")).toHaveText("Bet slip");
  await page.getByRole("button", { name: "Hide bet slip", exact: true }).click();
  // Closing animates: the slip slides out before it is hidden.
  await expect(page.locator(".room-panel")).toHaveClass(/room-panel-leave-active/);
  await expect(page.locator(".room-panel")).toBeHidden();
  const launcher = page.locator(".room-bet-launcher");
  await expect(launcher).toHaveText(/Bet slip/);
  await expect(launcher).toHaveClass(/is-hot/);
  await launcher.click();
  await expect(page.locator(".room-panel")).toHaveClass(/room-panel-enter-active/);
  await expect(page.locator(".room-panel")).toBeVisible();
  await expect(chatBox).toHaveValue("Draft that must survive");
  expect(eventConnections).toBe(connections);
  await chatBox.fill("");

  // Chat folds to its header and stays folded after a reload.
  await page.getByRole("button", { name: "Hide chat", exact: true }).click();
  await expect(chatBox).toBeHidden();
  const folded = await page.locator(".room-panel").boundingBox();
  expect(folded!.height).toBeLessThan(panel!.height);
  await page.reload();
  await expect(page.getByRole("button", { name: "Show chat", exact: true })).toBeVisible();
  await expect(chatBox).toBeHidden();
  await page.getByRole("button", { name: "Show chat", exact: true }).click();
  await expect(chatBox).toBeVisible();

  // ---------- betting: chips on a side, ×2, reset ----------
  await expect(chip(page, 10)).toHaveAttribute("aria-checked", "true");
  expect((await placeChip(page, "kara", 10)).status()).toBe(201);
  await expect(yourBet(page)).toHaveText("10");
  await expect(balance(page)).toHaveText("990");
  expect((await placeChip(page, "kara", 50)).status()).toBe(201);
  expect((await placeChip(page, "krus", 20)).status()).toBe(201);
  await expect(yourBet(page)).toHaveText("80");
  await expect(slip(page).locator(".bt-kara .bt-stack")).toHaveText("You 60");
  await expect(slip(page).locator(".bt-krus .bt-stack")).toHaveText("You 20");
  await slip(page).getByRole("button", { name: "Double your bet", exact: true }).click();
  await expect(yourBet(page)).toHaveText("160");
  await expect(balance(page)).toHaveText("840");
  await expect(slip(page).locator(".bt-kara .bt-stack")).toHaveText("You 120");
  // History → My bets lists every chip as its own bet.
  await expect(await myBetRows(page)).toHaveCount(5);
  await closePopover(page);
  // Reset refunds the round while betting is still open.
  const refunded = page.waitForResponse(
    (r) => r.url().endsWith(`/rooms/${id}/bets`) && r.request().method() === "DELETE",
  );
  await slip(page).getByRole("button", { name: "Reset", exact: true }).click();
  expect((await refunded).status()).toBe(200);
  await expect(yourBet(page)).toHaveText("0");
  await expect(balance(page)).toHaveText("1,000");
  await expect(slip(page).getByRole("button", { name: "Reset", exact: true })).toBeDisabled();
  // A chip larger than the balance is refused in the panel, without a request.
  await page.request.post(server.url + `/api/rooms/${id}/bets`, {
    headers: { "X-KK-Portal": "player" },
    data: { side: "krus", amount: 95000 },
  });
  await expect(balance(page)).toHaveText("50");
  await chip(page, 100).click();
  await sideCard(page, "kara", 100).click();
  await expect(slip(page).getByRole("alert")).toHaveText("Not enough coins for that chip.");
  await slip(page).getByRole("button", { name: "Reset", exact: true }).click();
  await expect(balance(page)).toHaveText("1,000");
  console.log("Desktop panel, launcher, chat fold, chip bets, ×2 and reset passed.");

  // ---------- popovers: history and game info ----------
  await page.getByRole("button", { name: "History", exact: true }).click();
  const history = page.getByRole("dialog", { name: "History", exact: true });
  // History reopens on the last tab used (My bets, above); switch to Results.
  await history.getByRole("tab", { name: "Results", exact: true }).click();
  await expect(history.getByRole("tab", { name: "Results", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(history).toContainText("The story starts with the first flip.");
  // Another tool button switches popovers directly.
  await page.getByRole("button", { name: "Game info", exact: true }).click();
  await expect(history).toHaveCount(0);
  const info = page.getByRole("dialog", { name: "Game info", exact: true });
  await expect(info).toContainText("10 – 1,000 coins");
  await page.keyboard.press("Escape");
  await expect(info).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Game info", exact: true })).toBeFocused();
  await page.getByRole("button", { name: "History", exact: true }).click();
  await page.mouse.click(600, 500);
  await expect(page.locator(".room-info-pop")).toHaveCount(0);
  // The full guide opens from Game info and replaces the popover.
  await openHowToPlay(page);
  await expect(page.locator(".room-info-pop")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toContainText("Three coins");
  await page.getByRole("button", { name: "Got it", exact: true }).click();
  console.log("History and game info popovers passed.");

  // ---------- room fullscreen (in-page fallback) ----------
  await page.getByRole("button", { name: "Enter room fullscreen", exact: true }).click();
  await expect(page.locator(".room-view")).toHaveClass(/is-room-fullscreen/);
  await fits(page);
  await page.keyboard.press("Escape");
  await expect(page.locator(".room-view")).not.toHaveClass(/is-room-fullscreen/);
  await expect(page.getByRole("button", { name: "Enter room fullscreen", exact: true })).toBeFocused();

  // ---------- a table that is not taking bets ----------
  await page.goto(server.url + `/rooms/${idle.id}`);
  await expect(slip(page).locator(".bt-closed")).toHaveText(/Wait for next round/);
  await expect(sideCard(page, "kara", 10)).toBeDisabled();
  await expect(page.locator(".room-bet-launcher")).toHaveCount(0);
  await page.getByRole("button", { name: "Hide bet slip", exact: true }).click();
  await expect(page.locator(".room-bet-launcher")).toHaveText(/Bet slip/);
  await expect(page.locator(".room-bet-launcher")).not.toHaveClass(/is-hot/);
  await page.locator(".room-bet-launcher").click();

  // ---------- phones: watch mode and bet mode ----------
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(server.url + `/rooms/${id}`);
  await fits(page);
  await expect(page.locator(".room-panel")).toBeHidden();
  const chatSwitch = page.locator(".room-chat-switch");
  await expect(chatSwitch).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator(".room-bet-launcher")).toBeVisible();
  // Chat on: livestream messages float over the video with their own box.
  await chatSwitch.click();
  await expect(page.locator(".room-view")).toHaveClass(/is-watch-chat/);
  await expect(chatBox).toBeVisible();
  await expect(slip(page)).toBeHidden();
  // Bet mode: the video sits above the sheet, never underneath it.
  await page.locator(".room-bet-launcher").click();
  await expect(page.locator(".room-view")).toHaveClass(/is-bet-chat/);
  await settled(page, ".room-panel");
  const video = await page.locator(".room-stage").boundingBox();
  const sheet = await page.locator(".room-panel").boundingBox();
  expect(video!.y + video!.height).toBeLessThanOrEqual(sheet!.y + 1);
  expect(Math.round(sheet!.y + sheet!.height)).toBe(844);
  await expect(slip(page).locator(".bt-reset")).toBeVisible();
  expect((await placeChip(page, "krus", 20)).status()).toBe(201);
  await expect(yourBet(page)).toHaveText("20");
  // The sheet's Chat button and the watch-mode switch share one setting.
  await page.getByRole("button", { name: "Hide chat over the video", exact: true }).click();
  await expect(page.locator(".room-view")).not.toHaveClass(/is-bet-chat/);
  await page.getByRole("button", { name: "Hide bet slip", exact: true }).click();
  await expect(chatSwitch).toHaveAttribute("aria-pressed", "false");
  await fits(page);
  await slip(page).waitFor({ state: "hidden" });
  console.log("Phone watch mode, floating chat and bet sheet passed.");

  // ---------- guests ----------
  const guest = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const guestPage = await guest.newPage();
  guestPage.on("pageerror", (error) => errors.push(error.message));
  await guestPage.goto(server.url + `/rooms/${id}`);
  await expect(guestPage.getByRole("heading", { name: "Sign in to watch the table" })).toBeVisible();
  await expect(guestPage.locator(".room-wallet")).toHaveCount(0);
  await expect(guestPage.locator(".room-panel-chat")).toHaveCount(0);
  await expect(slip(guestPage).getByRole("link", { name: "Sign in to bet", exact: true })).toBeVisible();
  await guest.close();

  expect(errors).toEqual([]);
  console.log("PASS: room layout on desktop, phones and for guests.");
} catch (error) {
  for (const context of browser?.contexts() ?? [])
    for (const page of context.pages())
      await page.screenshot({ path: "/tmp/kara-room-layout-failure.png" }).catch(() => {});
  console.log(server.output());
  throw error;
} finally {
  await browser?.close();
  await server.stop();
}
