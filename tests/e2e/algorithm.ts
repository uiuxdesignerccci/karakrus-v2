import { chromium, expect as baseExpect } from "@playwright/test";
import { existsSync } from "node:fs";
import { startTestServer } from "../helpers/server.ts";
import { coinMotionProfile } from "../../app/utils/coinMotion.ts";

const server = await startTestServer();
const expect = baseExpect.configure({ timeout: 15000 });
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
let releaseResult: (() => void) | undefined;
let releaseFallback: (() => void) | undefined;
try {
  browser = await chromium.launch({
    executablePath:
      process.env.CHROMIUM_PATH ||
      (existsSync("/usr/bin/chromium")
        ? "/usr/bin/chromium"
        : chromium.executablePath()),
    headless: true,
    args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
  });
  const adminContext = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  const playerContext = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  for (const [context, admin] of [
    [adminContext, true],
    [playerContext, false],
  ] as const) {
    const login = await context.request.post(server.url + "/api/login", {
      headers: { "X-KK-Portal": admin ? "admin" : "player" },
      data: admin
        ? { email: "admin@local.invalid", password: "MidnightAdmin123!" }
        : { email: "player@local.invalid", password: "MidnightPlayer123!" },
    });
    expect(login.ok()).toBeTruthy();
    context.setDefaultTimeout(15000);
  }
  const admin = await adminContext.newPage();
  const player = await playerContext.newPage();
  const errors: string[] = [];
  for (const page of [admin, player]) {
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (/hydration|extraneous non-props/i.test(message.text()))
        errors.push(message.text());
    });
  }
  await admin.goto(server.url + "/admin/rooms");
  await admin.getByRole("button", { name: "Create room", exact: true }).click();
  await admin.getByLabel("Game mode").selectOption("algorithm");
  await admin
    .getByLabel("Room name", { exact: true })
    .fill("Virtual browser table");
  await admin
    .getByRole("spinbutton", {
      name: "Betting countdown · seconds",
      exact: true,
    })
    .fill("5");
  await admin.getByLabel("Auto toss pause").fill("5");
  // One player is enough here; the minimum-player rule has its own test.
  await admin
    .getByLabel("Minimum players before tossing", { exact: true })
    .fill("1");
  await admin
    .getByRole("dialog")
    .getByRole("button", { name: "Create room", exact: true })
    .click();
  await expect(admin).toHaveURL(/\/admin\/rooms\/\d+$/);
  const id = admin.url().split("/").at(-1)!;
  await expect(admin.getByLabel("Virtual coin toss")).toBeVisible();
  await expect(admin.locator("video")).toHaveCount(0);
  await admin
    .getByRole("button", { name: "Edit settings", exact: true })
    .click();
  await expect(admin.getByLabel("Game mode")).toBeDisabled();
  await expect(admin.getByRole("tab", { name: "Streaming" })).toHaveCount(0);
  await expect(admin.getByRole("tab", { name: "AI detection" })).toHaveCount(0);
  await admin.getByRole("button", { name: "Cancel", exact: true }).click();
  await player.goto(server.url + `/rooms/${id}`);
  await expect(player.getByLabel("Virtual coin toss")).toBeVisible();
  await expect(player.locator(".coin-toss-stage")).toHaveClass(/is-3d/);
  await expect(admin.locator(".coin-toss-stage")).toHaveClass(/is-3d/);
  await expect(player.locator(".coin-3d-canvas")).toHaveAttribute(
    "data-motion",
    "idle",
  );
  await expect(player.locator("video")).toHaveCount(0);
  await expect(
    player.getByRole("button", { name: /Operator cam/ }),
  ).toHaveCount(0);
  // Delay settlement to verify the first landing stays unchanged when it arrives.
  const resultGate = new Promise<void>((resolve) => (releaseResult = resolve));
  await player.route(`**/api/rooms/${id}`, async (route) => {
    const response = await route.fetch();
    if ((await response.json()).room.status === "settled") await resultGate;
    await route.fulfill({ response });
  });
  await player.emulateMedia({ reducedMotion: "reduce" });
  await admin
    .getByRole("button", { name: "Start betting", exact: true })
    .click();
  await expect(player.locator(".toss-result")).toContainText(
    "Betting closes in",
  );
  await expect(player.locator(".coin-toss-stage")).toHaveClass(/is-tossing/);
  await expect(admin.locator(".coin-3d-canvas")).toHaveAttribute(
    "data-motion",
    "tossing",
  );
  await expect(admin.locator(".coin-3d-canvas")).toHaveAttribute(
    "data-phase",
    /dropping/,
  );
  await expect(player.locator(".coin-3d-canvas")).toHaveAttribute(
    "data-motion",
    "idle",
  );
  await player.emulateMedia({ reducedMotion: "no-preference" });
  await expect(player.locator(".coin-3d-canvas")).toHaveAttribute(
    "data-motion",
    "tossing",
  );
  await player.reload();
  await expect(player.locator(".coin-toss-stage")).toHaveClass(/is-3d/);
  await expect(player.locator(".coin-3d-canvas")).toHaveAttribute(
    "data-motion",
    /tossing|idle/,
  );
  const firstRoom = (
    await (
      await playerContext.request.get(server.url + `/api/rooms/${id}`)
    ).json()
  ).room;
  const hasRoll = [0, 1, 2].some(
    (i) => coinMotionProfile(firstRoom, i).rolling,
  );
  const sampledCoin = hasRoll
    ? [0, 1, 2].find((i) => coinMotionProfile(firstRoom, i).rolling)!
    : 0;
  const sampleTime = (p: number) =>
    firstRoom.toss_started_at +
    (firstRoom.toss_reveals_at - firstRoom.toss_started_at) *
      coinMotionProfile(firstRoom, sampledCoin).duration *
      p;
  // Keep RAF running while sampling short phases independently of GPU startup time.
  const restoreClock = await player.evaluateHandle((at) => {
    const original = Date.now;
    Date.now = () => at;
    return () => {
      Date.now = original;
    };
  }, sampleTime(0.16));
  try {
    await expect(player.locator(".coin-3d-canvas")).toHaveAttribute(
      "data-phase",
      /dropping/,
    );
    await player
      .getByLabel("Virtual coin toss")
      .screenshot({ path: "/tmp/kara-drop-entry.png" });
    await player.evaluate((at) => {
      Date.now = () => at;
    }, sampleTime(0.33));
    await expect(player.locator(".coin-3d-canvas")).toHaveAttribute(
      "data-phase",
      /bouncing/,
    );
    await player
      .getByLabel("Virtual coin toss")
      .screenshot({ path: "/tmp/kara-3d-flight.png" });
    await player.evaluate((at) => {
      Date.now = () => at;
    }, sampleTime(0.7));
    await expect(player.locator(".coin-3d-canvas")).toHaveAttribute(
      "data-phase",
      hasRoll ? /rolling/ : /wobbling/,
    );
    await player
      .getByLabel("Virtual coin toss")
      .screenshot({ path: "/tmp/kara-drop-roll.png" });
  } finally {
    await restoreClock.evaluate((restore) => restore());
    await restoreClock.dispose();
  }
  await expect(
    admin.getByRole("button", { name: /KARA wins|KRUS wins/ }),
  ).toHaveCount(0);
  await expect(admin.locator(".toss-result")).toContainText("wins");
  await expect(player.locator(".coin-3d-canvas")).toHaveAttribute(
    "data-motion",
    "idle",
  );
  await expect(player.locator(".toss-result")).toContainText("Result:");
  await expect(player.locator(".coin-3d-label:visible")).toHaveCount(3);
  const firstLanding = await player.locator(".coin-3d-canvas").screenshot();
  await player
    .getByLabel("Virtual coin toss")
    .screenshot({ path: "/tmp/kara-3d-awaiting-result.png" });
  releaseResult!();
  await expect(player.locator(".toss-result")).toContainText("wins");
  expect(
    (await player.locator(".coin-3d-canvas").screenshot()).equals(firstLanding),
  ).toBe(true);
  await player.unroute(`**/api/rooms/${id}`);
  await expect(player.locator(".coin-3d-canvas")).toHaveAttribute(
    "data-motion",
    "idle",
  );
  const snapshot = await playerContext.request.get(
    server.url + `/api/rooms/${id}`,
  );
  const result = (await snapshot.json()).room;
  expect(await player.locator(".coin-3d-label").allTextContents()).toEqual(
    result.coin_faces.map((s: string) => s.toUpperCase()),
  );
  await expect(admin.locator(".toss-result")).toContainText(
    result.result.toUpperCase(),
  );
  await player.reload();
  await expect(player.locator(".coin-toss-stage")).not.toHaveClass(
    /is-tossing/,
  );
  await expect(player.locator(".toss-result")).toContainText(
    result.result.toUpperCase(),
  );
  await expect(player.locator(".coin-toss-stage")).toHaveClass(/is-3d/);
  expect(
    await player.locator(".coin-3d-label").evaluateAll((labels) => {
      const result = document
        .querySelector(".toss-result")!
        .getBoundingClientRect();
      return labels.every(
        (label) => label.getBoundingClientRect().bottom <= result.top,
      );
    }),
  ).toBe(true);
  await player
    .getByLabel("Virtual coin toss")
    .screenshot({ path: "/tmp/kara-3d-settled.png" });
  // A lost graphics context must recover to the usable CSS table.
  await player.locator(".coin-3d-canvas").evaluate((canvas) => {
    (canvas as HTMLCanvasElement)
      .getContext("webgl2")!
      .getExtension("WEBGL_lose_context")!
      .loseContext();
  });
  await expect(player.locator(".coin-toss-stage")).not.toHaveClass(/is-3d/);
  await expect(player.locator(".toss-table")).toBeVisible();
  expect(await player.locator(".toss-face-name").allTextContents()).toEqual(
    result.coin_faces.map((side: string) => side.toUpperCase()),
  );
  await player.reload();
  await expect(player.locator(".coin-toss-stage")).toHaveClass(/is-3d/);
  const unsupported = await playerContext.newPage();
  await unsupported.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      type: string,
      ...args: unknown[]
    ) {
      if (type === "webgl" || type === "webgl2") return null;
      return Reflect.apply(original, this, [type, ...args]);
    } as typeof original;
  });
  await unsupported.goto(server.url + `/rooms/${id}`);
  await expect(unsupported.locator(".coin-toss-stage")).not.toHaveClass(
    /is-3d/,
  );
  await expect(unsupported.locator(".toss-table")).toBeVisible();
  await expect(unsupported.locator(".toss-result")).toContainText(
    result.result.toUpperCase(),
  );
  await player.screenshot({ path: "/tmp/kara-algorithm-desktop.png" });
  await player.setViewportSize({ width: 390, height: 844 });
  await player
    .getByRole("button", { name: "Enter room fullscreen", exact: true })
    .click();
  await expect(player.locator(".room-view")).toHaveClass(/is-room-fullscreen/);
  await expect(player.getByLabel("Virtual coin toss")).toBeVisible();
  expect(
    await player.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await player.screenshot({ path: "/tmp/kara-algorithm-mobile.png" });
  await player
    .getByRole("button", { name: "Exit room fullscreen", exact: true })
    .click();
  await expect(player.locator(".room-view")).not.toHaveClass(
    /is-room-fullscreen/,
  );
  await player.setViewportSize({ width: 320, height: 568 });
  await player
    .getByRole("button", { name: "Enter room fullscreen", exact: true })
    .click();
  await expect(player.getByLabel("Virtual coin toss")).toBeVisible();
  // The camera chips (here "VIRTUAL") stay in the header's second row.
  await expect(player.locator(".video-top .live-badge")).toBeInViewport();
  expect(
    await player.locator(".toss-result").evaluate((el) => {
      const result = el.getBoundingClientRect();
      const stage = el.closest(".coin-toss-stage")!.getBoundingClientRect();
      return result.top >= stage.top && result.bottom <= stage.bottom;
    }),
  ).toBe(true);
  expect(
    await player.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await player.screenshot({ path: "/tmp/kara-algorithm-small-mobile.png" });
  await player
    .getByRole("button", { name: "Exit room fullscreen", exact: true })
    .click();
  await expect(player.locator(".room-view")).not.toHaveClass(
    /is-room-fullscreen/,
  );
  await player.setViewportSize({ width: 390, height: 844 });
  await player
    .getByRole("button", { name: "Enter room fullscreen", exact: true })
    .click();
  const videoFullscreen = player.getByRole("button", {
    name: "Enter video fullscreen",
    exact: true,
  });
  if (await videoFullscreen.count()) {
    await videoFullscreen.click();
    await expect(player.locator(".video-host")).toHaveClass(/is-fullscreen/);
    await expect(player.getByLabel("Virtual coin toss")).toBeVisible();
    await player
      .getByRole("button", { name: "Exit video fullscreen", exact: true })
      .click();
  } else {
    // The current virtual-room UI hides this control; exercise its layout directly.
    await player
      .locator(".video-host")
      .evaluate((host) => host.classList.add("is-fullscreen"));
    await expect(player.getByLabel("Virtual coin toss")).toBeVisible();
    expect(
      await player.locator(".coin-3d-canvas").evaluateAll((coins) =>
        coins.every((coin) => {
          const rect = coin.getBoundingClientRect();
          return (
            rect.left >= 0 &&
            rect.right <= innerWidth &&
            rect.top >= 0 &&
            rect.bottom <= innerHeight
          );
        }),
      ),
    ).toBe(true);
    await player.screenshot({ path: "/tmp/kara-3d-video-layout.png" });
    await player
      .locator(".video-host")
      .evaluate((host) => host.classList.remove("is-fullscreen"));
    console.log(
      "Video fullscreen control is hidden; verified its animation layout without changing the UI.",
    );
  }
  await player
    .getByRole("button", { name: "Exit room fullscreen", exact: true })
    .click();
  const persistentCanvas = await player
    .locator(".coin-3d-canvas")
    .elementHandle();
  await admin
    .getByRole("button", { name: "Start auto toss", exact: true })
    .click();
  await expect(player.locator(".toss-result")).toContainText(
    "Betting closes in",
  );
  const fallbackGate = new Promise<void>(
    (resolve) => (releaseFallback = resolve),
  );
  await unsupported.route(`**/api/rooms/${id}`, async (route) => {
    const response = await route.fetch();
    if ((await response.json()).room.status === "settled") await fallbackGate;
    await route.fulfill({ response });
  });
  await expect(unsupported.locator(".coin-toss-stage")).toHaveClass(
    /is-tossing/,
  );
  await expect(unsupported.locator(".toss-spinner").first()).toHaveCSS(
    "animation-name",
    /coin-drop/,
  );
  await unsupported.emulateMedia({ reducedMotion: "reduce" });
  expect(
    await unsupported
      .locator(".toss-spinner, .toss-disc")
      .evaluateAll((coins) =>
        coins.every((coin) => getComputedStyle(coin).animationName === "none"),
      ),
  ).toBe(true);
  await unsupported.emulateMedia({ reducedMotion: "no-preference" });
  await expect(unsupported.locator(".toss-result")).toContainText("Result:");
  const fallbackLanding = await unsupported.locator(".toss-table").screenshot();
  releaseFallback!();
  await expect(player.locator(".toss-result")).toContainText("wins");
  await expect(unsupported.locator(".toss-result")).toContainText("wins");
  expect(
    (await unsupported.locator(".toss-table").screenshot()).equals(
      fallbackLanding,
    ),
  ).toBe(true);
  await unsupported.close();
  await expect(player.locator(".toss-next")).toContainText(
    "Next betting window in",
  );
  await expect(player.locator(".toss-result")).toContainText(
    "Betting closes in",
  );
  expect(await persistentCanvas!.evaluate((canvas) => canvas.isConnected)).toBe(
    true,
  );
  await expect(player.locator(".coin-toss-stage")).toHaveClass(/is-3d/);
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
  await expect(player.locator(".toss-result")).toContainText("wins");
  await expect(player.locator(".toss-next")).toContainText(
    "Final round complete",
  );
  const finishedResponse = await playerContext.request.get(
    server.url + `/api/rooms/${id}`,
  );
  const finished = (await finishedResponse.json()).room;
  expect(finished.auto_toss).toBe(false);
  expect(finished.final).toBe(1);
  expect(finished.next_round_at).toBe(null);
  await expect(
    admin.getByRole("button", { name: "Start auto toss", exact: true }),
  ).toBeEnabled();
  await expect(
    admin.getByRole("button", { name: "Start betting", exact: true }),
  ).toBeEnabled();
  await admin
    .getByRole("button", { name: "Start betting", exact: true })
    .click();
  await expect(player.locator(".toss-result")).toContainText(
    "Betting closes in",
  );
  const resumedResponse = await playerContext.request.get(
    server.url + `/api/rooms/${id}`,
  );
  const resumed = (await resumedResponse.json()).room;
  expect(resumed.round_number).toBe(finished.round_number + 1);
  expect(resumed.final).toBe(0);
  expect(resumed.auto_toss).toBe(false);
  expect(errors).toEqual([]);
  console.log(
    "3D toss, shared outcomes, reduced motion, mobile/fullscreen, graphics fallback and persistent automatic rounds passed.",
  );
} finally {
  releaseResult?.();
  releaseFallback?.();
  await browser?.close();
  await server.stop();
}
