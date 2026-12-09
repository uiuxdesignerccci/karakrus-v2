import { chromium, expect as baseExpect } from "@playwright/test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { spawn, type ChildProcess } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PlayerNotification } from "../../shared/types/notifications.ts";
import { startTestServer } from "../helpers/server.ts";
import { addAudioProbe } from "../helpers/audio.ts";

const server = await startTestServer();
const expect = baseExpect.configure({ timeout: 15000 });
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
let chrome: ChildProcess | undefined;
const profile = mkdtempSync(join(tmpdir(), "kara-background-chrome-"));
try {
  const executablePath =
    process.env.CHROMIUM_PATH ||
    (existsSync("/usr/bin/chromium")
      ? "/usr/bin/chromium"
      : chromium.executablePath());
  // Attach without Playwright's forced-focus override so tab visibility is native.
  chrome = spawn(
    executablePath,
    [
      `--user-data-dir=${profile}`,
      "--remote-debugging-port=0",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-background-networking",
      "--disable-sync",
      "--no-sandbox",
      "--autoplay-policy=user-gesture-required",
      "about:blank",
    ],
    { stdio: "ignore" },
  );
  const portFile = join(profile, "DevToolsActivePort");
  await expect.poll(() => existsSync(portFile)).toBe(true);
  const port = readFileSync(portFile, "utf8").split("\n")[0];
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, {
    noDefaults: true,
  });
  const context = browser.contexts()[0]!;
  await addAudioProbe(context, false);
  // Audio timing does not require a GPU; keep the renderer out of this regression.
  await context.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      type: string,
      ...args: unknown[]
    ) {
      return type === "webgl2"
        ? null
        : Reflect.apply(getContext, this, [type, ...args]);
    } as typeof getContext;
  });
  const login = await context.request.post(server.url + "/api/login", {
    data: { email: "player@local.invalid", password: "MidnightPlayer123!" },
  });
  expect(login.ok()).toBe(true);
  const payload = await (
    await context.request.get(server.url + "/api/rooms/1")
  ).json();
  Object.assign(payload.room, {
    status: "waiting",
    game_mode: "algorithm",
    stream_provider: "off",
    staff_stream_provider: "off",
  });
  const notices: PlayerNotification[] = [];
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/api/rooms/1", (route) =>
    route.fulfill({ json: payload }),
  );
  await page.route("**/api/notifications", (route) =>
    route.fulfill({
      json: {
        items: [...notices].reverse(),
        unreadCount: notices.length,
        latestId: notices.length,
        nextCursor: null,
      },
    }),
  );
  async function broadcast() {
    const response = page.waitForResponse(
      (response) => new URL(response.url()).pathname === "/api/notifications",
    );
    const sent = await context.request.post(
      server.url + "/api/notifications/read",
      { data: { all: true, through: 0 } },
    );
    expect(sent.ok()).toBe(true);
    await response;
  }
  async function result(round: number, outcome: "win" | "loss") {
    notices.push({
      id: notices.length + 1,
      kind: "bet_result",
      title: "Background result",
      body: "Your round settled.",
      room_id: 1,
      round_number: round,
      destination: "/rooms/1",
      created: Date.now(),
      read_at: null,
      settlement: {
        round_number: round,
        result: "kara",
        outcome,
        amount: 100,
        payout: outcome === "win" ? 190 : 0,
      },
    });
    await broadcast();
    await expect(page.locator(".notification-bell")).toHaveAttribute(
      "aria-label",
      `Notifications, ${notices.length} unread`,
    );
  }
  const clips = (min: number, max: number) =>
    page.evaluate(
      ([min, max]) =>
        window.audioProbe.clips.filter(
          (clip) => clip.duration > min! && clip.duration < max!,
        ),
      [min, max],
    );
  const lossCount = () =>
    page.evaluate(
      () =>
        window.audioProbe.notes.filter((note) => note.frequency === 392).length,
    );
  await page.goto(server.url + "/rooms/1");
  await page.bringToFront();
  await expect(page.locator(".room-view")).toBeVisible();
  await page.locator(".room-tools [data-sound-toggle]").click();
  await page.locator(".room-tools [data-sound-toggle]").click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        window.audioProbe.notes.some((note) => note.frequency === 880),
      ),
    )
    .toBe(true);
  // Open the second tab in the game's window.
  const otherOpened = context.waitForEvent("page");
  await page.evaluate((url) => {
    window.open(url, "_blank");
  }, server.url + "/login");
  const other = await otherOpened;
  await other.waitForLoadState();
  await page.bringToFront();
  await expect
    .poll(() => page.evaluate(() => document.visibilityState))
    .toBe("visible");
  await other.bringToFront();
  // This is the browser's actual visibility state, with no test getter installed.
  await expect
    .poll(() => page.evaluate(() => document.visibilityState))
    .toBe("hidden");
  const closesAt = Date.now() + 6000;
  Object.assign(payload.room, { status: "betting", closes_at: closesAt });
  await broadcast();
  await expect.poll(async () => (await clips(1.05, 1.1)).length).toBe(1);
  await expect.poll(async () => (await clips(6, 7)).length).toBe(1);
  await expect.poll(async () => (await clips(6, 7))[0]?.endedAt).toBeDefined();
  const countdown = (await clips(6, 7))[0]!;
  expect(Math.abs(countdown.at - (closesAt - 3000))).toBeLessThan(600);
  expect(Math.abs(countdown.endedAt! - closesAt)).toBeLessThan(600);

  const tossAt = Date.now();
  Object.assign(payload.room, {
    status: "closed",
    toss_started_at: tossAt,
    toss_reveals_at: tossAt + 2500,
    coin_faces: ["kara", "krus", "kara"],
  });
  await broadcast();
  await expect.poll(async () => (await clips(10, 11)).length).toBe(1);
  await expect
    .poll(async () => (await clips(10, 11))[0]?.endedAt)
    .toBeDefined();
  expect(
    Math.abs((await clips(10, 11))[0]!.endedAt! - payload.room.toss_reveals_at),
  ).toBeLessThan(600);
  expect(await page.evaluate(() => document.visibilityState)).toBe("hidden");
  await result(1, "win");
  await expect.poll(async () => (await clips(1, 1.05)).length).toBe(1);
  await result(2, "loss");
  await expect.poll(lossCount).toBe(1);
  await result(1, "win");
  expect(await clips(1, 1.05)).toHaveLength(1);
  await expect(page.locator(".outcome-effect")).toHaveCount(0);
  await page.bringToFront();
  await expect(page.locator(".outcome-effect")).toHaveAttribute(
    "data-round",
    "1",
  );
  await page.keyboard.press("Escape");
  await expect(page.locator(".outcome-effect")).toHaveAttribute(
    "data-round",
    "2",
  );
  expect(await clips(1, 1.05)).toHaveLength(1);
  expect(await lossCount()).toBe(1);
  await page.keyboard.press("Escape");

  await page.locator(".room-tools [data-sound-toggle]").click();
  await other.bringToFront();
  await expect
    .poll(() => page.evaluate(() => document.visibilityState))
    .toBe("hidden");
  await result(3, "win");
  expect(await clips(1, 1.05)).toHaveLength(1);
  await page.bringToFront();
  await expect(page.locator(".outcome-effect")).toHaveAttribute(
    "data-round",
    "3",
  );
  await page.locator(".room-tools [data-sound-toggle]").click();
  expect(await clips(1, 1.05)).toHaveLength(1);
  await page.keyboard.press("Escape");

  const nextTossAt = Date.now();
  Object.assign(payload.room, {
    toss_started_at: nextTossAt,
    toss_reveals_at: nextTossAt + 10000,
  });
  await other.bringToFront();
  await broadcast();
  await expect.poll(async () => (await clips(10, 11)).length).toBe(2);
  const cancellations = await page.evaluate(
    () => window.audioProbe.clipCancellations,
  );
  const logout = await context.request.post(server.url + "/api/logout", {
    data: {},
  });
  expect(logout.ok()).toBe(true);
  await expect(page.locator(".notification-bell")).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => window.audioProbe.clipCancellations))
    .toBeGreaterThan(cancellations);
  expect(errors).toEqual([]);
  console.log(
    "Real background tab: betting cue, countdown timing, toss cutoff, successive results, duplicate/replay suppression, mute and logout cleanup passed.",
  );
} finally {
  await browser?.close();
  if (chrome && chrome.exitCode === null && chrome.signalCode === null) {
    const exited = new Promise<void>((resolve) =>
      chrome!.once("exit", () => resolve()),
    );
    chrome.kill("SIGTERM");
    const fallback = setTimeout(() => chrome!.kill("SIGKILL"), 5000);
    await exited;
    clearTimeout(fallback);
  }
  rmSync(profile, { recursive: true, force: true });
  await server.stop();
}
