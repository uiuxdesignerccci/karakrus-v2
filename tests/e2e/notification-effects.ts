import { chromium, expect as baseExpect } from "@playwright/test";
import { existsSync } from "node:fs";
import type { PlayerNotification } from "../../shared/types/notifications.ts";
import type { SettlementSummary } from "../../shared/types/game.ts";
import { startTestServer } from "../helpers/server.ts";
import { addAudioProbe } from "../helpers/audio.ts";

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
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  await addAudioProbe(context);
  const loggedIn = await context.request.post(server.url + "/api/login", {
    data: { email: "player@local.invalid", password: "MidnightPlayer123!" },
  });
  expect(loggedIn.ok()).toBe(true);
  await context.addInitScript(() => {
    let visibility = "visible";
    Object.defineProperty(document, "visibilityState", {
      get: () => visibility,
      configurable: true,
    });
    Object.assign(window, {
      setEffectTestVisibility: (value: string) => {
        visibility = value;
        document.dispatchEvent(new Event("visibilitychange"));
      },
    });
  });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (/hydration/i.test(message.text())) errors.push(message.text());
  });
  let nextId = 0;
  const notices: PlayerNotification[] = [];
  function notice(
    kind: PlayerNotification["kind"],
    round = 1,
    outcome?: SettlementSummary["outcome"],
    roomId = 2,
  ): PlayerNotification {
    const id = ++nextId;
    return {
      id,
      kind,
      title: `Effect ${kind} ${id}`,
      body: "A new player update.",
      room_id: roomId,
      round_number: round,
      settlement: outcome
        ? {
            round_number: round,
            result: "kara",
            outcome,
            amount: 100,
            payout: outcome === "win" ? 190 : outcome === "refund" ? 100 : 0,
          }
        : null,
      destination: "/notifications",
      created: Date.now(),
      read_at: null,
    };
  }
  notices.push(notice("bet_result", 1, "win"));
  await page.route("**/api/notifications", (route) =>
    route.fulfill({
      json: {
        items: [...notices].sort((a, b) => b.id - a.id),
        unreadCount: notices.length,
        latestId: nextId,
        nextCursor: null,
      },
    }),
  );
  async function deliver(...items: PlayerNotification[]) {
    notices.push(...items);
    const refresh = page.waitForResponse(
      (response) => new URL(response.url()).pathname === "/api/notifications",
    );
    const broadcast = await context.request.post(
      server.url + "/api/notifications/read",
      { data: { all: true, through: 0 } },
    );
    expect(broadcast.ok()).toBe(true);
    await refresh;
  }
  const effect = page.locator(".outcome-effect");
  const winCount = () =>
    page.evaluate(
      () =>
        window.audioProbe.clips.filter(
          (clip) => clip.duration > 1 && clip.duration < 1.05,
        ).length,
    );
  const soundCount = (frequency: number) =>
    page.evaluate(
      (value) =>
        window.audioProbe.notes.filter((note) => note.frequency === value)
          .length,
      frequency,
    );
  await page.goto(server.url + "/notifications");
  await expect(page.locator(".notification-card")).toHaveCount(1);
  await expect(effect).toHaveCount(0);
  expect(await winCount()).toBe(0);
  await page.locator("[data-sound-toggle]").click();
  await page.locator("[data-sound-toggle]").click();
  await expect.poll(() => soundCount(880)).toBe(1);
  await deliver(notice("bet_result", 2, "win"));
  await expect(effect).toHaveAttribute("data-round", "2");
  await expect.poll(winCount).toBe(1);
  const clipDuration = await page.evaluate(
    () => window.audioProbe.clips[0]!.duration,
  );
  expect(clipDuration).toBeGreaterThan(1);
  expect(clipDuration).toBeLessThan(1.1);
  await page.evaluate(() => (window as any).setEffectTestVisibility("hidden"));
  await expect(effect).toHaveCount(0);
  expect(await page.evaluate(() => window.audioProbe.clipCancellations)).toBe(
    0,
  );
  await page.evaluate(() => (window as any).setEffectTestVisibility("visible"));
  await expect(effect).toHaveAttribute("data-round", "2");
  expect(await winCount()).toBe(1);
  await expect(effect.locator(".reward-coin")).toHaveCount(24);
  await expect(effect.locator(".reward-coin").first()).toHaveCSS(
    "animation-name",
    /^reward-coin-fall/,
  );
  await expect(effect).toContainText("Room #2");
  const original = await effect.elementHandle();
  await deliver(notice("bet_result", 2, "win"));
  expect(await original!.evaluate((node) => node.isConnected)).toBe(true);
  await expect(effect).toHaveCount(1);
  expect(await winCount()).toBe(1);
  await page.keyboard.press("Escape");
  await expect(effect).toHaveCount(0);

  await deliver(
    notice("bet_result", 3, "loss"),
    notice("bet_result", 4, "refund"),
  );
  await expect(effect).toHaveAttribute("data-outcome", "loss");
  await expect.poll(() => soundCount(392)).toBe(1);
  await expect(effect.locator(".outcome-loss-ring")).toHaveCount(2);
  await page.keyboard.press("Escape");
  await expect(effect).toHaveAttribute("data-outcome", "refund");
  await expect(effect).toContainText("Bets refunded");
  expect(await winCount()).toBe(1);
  expect(await soundCount(392)).toBe(1);
  await expect(effect.locator(".reward-coin")).toHaveCount(0);
  await expect(effect).toHaveCount(0, { timeout: 5000 });

  await page.emulateMedia({ reducedMotion: "reduce" });
  await deliver(notice("bet_result", 5, "win"));
  await expect(effect.locator(".outcome-particles")).toHaveCSS(
    "display",
    "none",
  );
  await expect(effect.locator(".outcome-card")).toHaveCSS(
    "animation-name",
    "none",
  );
  await page.keyboard.press("Escape");
  await page.emulateMedia({ reducedMotion: "no-preference" });

  await page.evaluate(() => (window as any).setEffectTestVisibility("hidden"));
  await deliver(
    notice("bet_result", 6, "win"),
    notice("bet_result", 7, "loss"),
  );
  await expect(effect).toHaveCount(0);
  await expect.poll(winCount).toBe(3);
  await expect.poll(() => soundCount(392)).toBe(2);
  await deliver(notice("bet_result", 6, "win"));
  expect(await winCount()).toBe(3);
  await page.evaluate(() => (window as any).setEffectTestVisibility("visible"));
  await expect(effect).toHaveAttribute("data-round", "6");
  await expect.poll(() => winCount()).toBe(3);
  await page.keyboard.press("Escape");
  await expect(effect).toHaveAttribute("data-round", "7");
  await expect.poll(() => soundCount(392)).toBe(2);
  await page.keyboard.press("Escape");
  await expect(effect).toHaveCount(0);

  await page.locator("[data-sound-toggle]").click();
  await page.evaluate(() => (window as any).setEffectTestVisibility("hidden"));
  await deliver(notice("bet_result", 8, "win"));
  await expect(effect).toHaveCount(0);
  expect(await winCount()).toBe(3);
  await page.evaluate(() => (window as any).setEffectTestVisibility("visible"));
  await expect(effect).toHaveAttribute("data-round", "8");
  expect(await winCount()).toBe(3);
  await page.keyboard.press("Escape");
  await page.locator("[data-sound-toggle]").click();
  expect(await winCount()).toBe(3);

  for (const kind of [
    "invitation",
    "room_created",
    "final_round",
    "room_ended",
    "access_changed",
    "coins_received",
  ] as const) {
    // Clear previous toasts so each animation is checked independently.
    while (await page.locator(".notification-toast > button").count())
      await page.locator(".notification-toast > button").first().click();
    await deliver(notice(kind));
    const icon = page.locator(`[data-effect="${kind}"]`);
    await expect(icon).toHaveCount(1);
    const animated =
      kind === "invitation"
        ? icon.locator(".notification-envelope-flap")
        : kind === "room_ended"
          ? icon.locator(".notification-check")
          : icon.locator("svg");
    await expect(animated).not.toHaveCSS("animation-name", "none");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(animated).toHaveCSS("animation-name", "none");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    if (kind === "coins_received") {
      await expect(
        page.locator(
          ".notification-toast .coin-shower.is-compact .reward-coin",
        ),
      ).toHaveCount(8);
      await expect(icon.locator("svg")).toHaveCSS("opacity", "1");
      await page.screenshot({
        path: "/tmp/kara-notification-coins-received.png",
      });
    }
  }
  await deliver(notice("bet_result", 8));
  await expect(effect).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".notification-card")).toHaveCount(notices.length);
  await expect(effect).toHaveCount(0);
  await expect(page.locator(".notification-effect-icon")).toHaveCount(0);
  expect(await winCount()).toBe(0);

  await page.goto(server.url + "/rooms/1");
  await expect(
    page.getByRole("button", {
      name: `Notifications, ${notices.length} unread`,
      exact: true,
    }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Enter room fullscreen", exact: true })
    .click();
  await deliver(notice("bet_result", 9, "win"));
  await expect(effect).toHaveAttribute("data-round", "9");
  expect(
    await effect.evaluate(
      (node) =>
        !document.fullscreenElement ||
        document.fullscreenElement.contains(node),
    ),
  ).toBe(true);
  expect(
    await page
      .locator(".notification-toasts")
      .evaluate(
        (node) =>
          !document.fullscreenElement ||
          document.fullscreenElement.contains(node),
      ),
  ).toBe(true);
  await page
    .getByRole("button", { name: "Dismiss result", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Exit room fullscreen", exact: true })
    .click();
  await page.setViewportSize({ width: 390, height: 844 });
  await deliver(notice("bet_result", 10, "win"));
  await expect(effect).toHaveAttribute("data-round", "10");
  await expect(effect).toHaveCSS("opacity", "1");
  await expect
    .poll(() =>
      effect.locator(".reward-coin").evaluateAll((coins) =>
        coins.some((coin) => {
          const rect = coin.getBoundingClientRect();
          return rect.top > 80 && rect.bottom < innerHeight - 80;
        }),
      ),
    )
    .toBe(true);
  expect(
    await effect.locator(".outcome-card").evaluate((node) => {
      const rect = node.getBoundingClientRect();
      return (
        rect.left >= 0 &&
        rect.right <= innerWidth &&
        rect.top >= 0 &&
        rect.bottom <= innerHeight
      );
    }),
  ).toBe(true);
  await page.screenshot({ path: "/tmp/kara-notification-coin-win-mobile.png" });
  await page.keyboard.press("Escape");
  await deliver(notice("bet_result", 11, "loss"));
  await expect(effect).toHaveAttribute("data-round", "11");
  await expect.poll(() => soundCount(392)).toBe(1);
  await context.request.post(server.url + "/api/logout", { data: {} });
  await expect(effect).toHaveCount(0);
  await expect(page.locator(".notification-bell")).toHaveCount(0);
  expect(errors).toEqual([]);
  console.log(
    "Gold coin effects, queued results, deduplication, history suppression, notification animations, hidden tabs, reduced motion, fullscreen, mobile and logout cleanup passed.",
  );
} finally {
  await browser?.close();
  await server.stop();
}
