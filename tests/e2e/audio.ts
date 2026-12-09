import { chromium, expect as baseExpect } from "@playwright/test";
import { existsSync } from "node:fs";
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
    args: ["--autoplay-policy=user-gesture-required"],
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  await addAudioProbe(context);
  for (const admin of [false, true]) {
    const response = await context.request.post(server.url + "/api/login", {
      headers: { "X-KK-Portal": admin ? "admin" : "player" },
      data: admin
        ? { email: "admin@local.invalid", password: "MidnightAdmin123!" }
        : { email: "player@local.invalid", password: "MidnightPlayer123!" },
    });
    expect(response.ok()).toBe(true);
  }
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (/hydration/i.test(message.text())) errors.push(message.text());
  });
  const notes = () =>
    page.evaluate(() => window.audioProbe.notes.map((note) => note.frequency));
  const tossClips = () =>
    page.evaluate(() =>
      window.audioProbe.clips.filter((clip) => clip.duration > 10),
    );
  const countdownClips = () =>
    page.evaluate(() =>
      window.audioProbe.clips.filter((clip) => clip.duration === 6.5),
    );
  const startClips = () =>
    page.evaluate(() =>
      window.audioProbe.clips.filter(
        (clip) => clip.duration > 1.05 && clip.duration < 1.1,
      ),
    );
  const reset = () =>
    page.evaluate(() => {
      window.audioProbe.notes = [];
    });
  await page.goto(server.url + "/lobby");
  await expect(page.locator("[data-ready='true']")).toHaveCount(1);
  expect(await page.evaluate(() => window.audioProbe.contexts)).toBe(0);
  expect(await notes()).toEqual([]);
  const howTo = page
    .locator(".site-nav")
    .getByRole("button", { name: "How to play", exact: true });
  await howTo.click();
  await expect.poll(notes).toEqual([880]);
  expect(await page.evaluate(() => Math.max(...window.audioProbe.peaks))).toBe(
    0.18,
  );
  await page.keyboard.press("Escape");
  await reset();
  await howTo.focus();
  await page.keyboard.press("Enter");
  await expect.poll(notes).toEqual([880]);
  await page.keyboard.press("Escape");
  await reset();
  await page
    .locator(".site-nav")
    .getByRole("link", { name: "Invitations", exact: true })
    .click();
  await expect(page).toHaveURL(server.url + "/invitations");
  await expect.poll(notes).toEqual([660, 880]);

  await page
    .getByRole("button", { name: "Mute sound effects", exact: true })
    .click();
  expect(
    await page.evaluate(() => localStorage.getItem("kk-sound-muted")),
  ).toBe("true");
  await reset();
  await howTo.click();
  await page.keyboard.press("Escape");
  expect(await notes()).toEqual([]);
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Unmute sound effects", exact: true }),
  ).toHaveAttribute("aria-pressed", "false");
  expect(await page.evaluate(() => window.audioProbe.contexts)).toBe(0);
  await page
    .getByRole("button", { name: "Unmute sound effects", exact: true })
    .click();
  await expect.poll(notes).toEqual([880]);

  // Keep room state deterministic while exercising the real mounted room page.
  const payload = await (
    await context.request.get(server.url + "/api/rooms/1")
  ).json();
  Object.assign(payload.room, {
    status: "waiting",
    stream_provider: "off",
    staff_stream_provider: "off",
    min_players: 1,
  });
  await page.route("**/api/rooms/1", (route) =>
    route.fulfill({ json: payload }),
  );
  const clockStart = new Date("2026-12-04T00:00:00Z");
  await page.clock.install({ time: clockStart });
  await page.clock.pauseAt(clockStart);
  await page.goto(server.url + "/rooms/1");
  await expect(page.locator(".room-view")).toBeVisible();
  await page.locator(".room-tools [data-sound-toggle]").click();
  await page.locator(".room-tools [data-sound-toggle]").click();
  await expect.poll(notes).toEqual([880]);
  expect(await startClips()).toHaveLength(0);
  async function updateRoom(changes: object) {
    Object.assign(payload.room, changes);
    const response = page.waitForResponse(
      (response) => new URL(response.url()).pathname === "/api/rooms/1",
    );
    await context.request.post(server.url + "/api/notifications/read", {
      data: { all: true, through: 0 },
    });
    await response;
    await expect(page.locator(".room-id-status")).toContainText(
      payload.room.status === "betting"
        ? "Betting open"
        : payload.room.status === "waiting_players"
          ? "Waiting for players"
          : "Toss in progress",
    );
  }
  await updateRoom({
    status: "betting",
    closes_at: clockStart.getTime() + 20000,
  });
  expect(await startClips()).toHaveLength(1);
  expect((await startClips())[0]!.at).toBe(clockStart.getTime());
  await updateRoom({});
  expect(await startClips()).toHaveLength(1);
  await reset();
  // Picking a chip plays the usual button click; countdown ticks are counted after it.
  await page.getByRole("radio", { name: /coin chip$/ }).nth(1).click();
  await reset();
  expect(await notes()).toEqual([]);
  await page.clock.runFor(3000);
  expect(await notes()).toEqual([1000, 1000, 1000]);
  await page.evaluate(() => window.audioProbe.setVisibility("hidden"));
  await page.clock.runFor(3000);
  expect(await notes()).toHaveLength(6);
  await page.evaluate(() => window.audioProbe.setVisibility("visible"));
  await page.clock.runFor(1000);
  expect(await notes()).toHaveLength(7);
  await page.clock.runFor(9000);
  expect(await countdownClips()).toHaveLength(0);
  await reset();
  await page.clock.runFor(1000);
  expect(await countdownClips()).toHaveLength(1);
  expect((await countdownClips())[0]!.offset).toBe(0);
  expect((await countdownClips())[0]!.at).toBe(clockStart.getTime() + 17000);
  expect(await notes()).toEqual([]);
  await updateRoom({});
  expect(await countdownClips()).toHaveLength(1);
  await page.clock.runFor(500);
  await page.evaluate(() => window.audioProbe.setVisibility("hidden"));
  await page.clock.runFor(500);
  expect(await countdownClips()).toHaveLength(1);
  await page.evaluate(() => window.audioProbe.setVisibility("visible"));
  await page.clock.runFor(100);
  expect(await countdownClips()).toHaveLength(1);
  await page.locator(".room-tools [data-sound-toggle]").click();
  await page.clock.runFor(400);
  expect(await countdownClips()).toHaveLength(1);
  await page.locator(".room-tools [data-sound-toggle]").click();
  await page.clock.runFor(500);
  expect(await countdownClips()).toHaveLength(2);
  expect((await countdownClips())[1]!.offset).toBeGreaterThanOrEqual(1.5);
  await page.clock.runFor(1000);
  expect((await notes()).filter((frequency) => frequency === 1000)).toEqual([]);
  expect(await countdownClips()).toHaveLength(2);
  expect(await startClips()).toHaveLength(1);
  await updateRoom({ status: "waiting_players", closes_at: null });
  await reset();
  await page.clock.runFor(2000);
  expect(await notes()).toEqual([]);
  await updateRoom({
    status: "betting",
    closes_at: await page.evaluate(() => Date.now() + 5000),
  });
  expect(await startClips()).toHaveLength(2);
  await page.clock.runFor(1000);
  expect(await notes()).toEqual([1000]);
  await updateRoom({ status: "closed" });
  expect(await notes()).toEqual([1000, 440, 330]);
  await page.clock.runFor(2000);
  expect(await notes()).toHaveLength(3);

  const cancellationsBeforeToss = await page.evaluate(
    () => window.audioProbe.clipCancellations,
  );
  const tossStart = await page.evaluate(() => Date.now());
  await reset();
  await updateRoom({
    game_mode: "algorithm",
    toss_started_at: tossStart,
    toss_reveals_at: tossStart + 3000,
    coin_faces: ["kara", "krus", "kara"],
  });
  await expect(page.locator(".coin-toss-stage")).toHaveClass(/is-tossing/);
  expect(await tossClips()).toHaveLength(1);
  expect((await tossClips())[0]!.duration).toBeLessThan(11);
  expect((await tossClips())[0]!.offset).toBe(0);
  await page.clock.runFor(1000);
  expect(await tossClips()).toHaveLength(1);
  expect(await notes()).toEqual([]);
  await updateRoom({});
  expect(await tossClips()).toHaveLength(1);
  await page.locator(".room-tools [data-sound-toggle]").click();
  expect(await page.evaluate(() => window.audioProbe.clipCancellations)).toBe(
    cancellationsBeforeToss + 1,
  );
  await reset();
  await page.clock.runFor(500);
  expect(await notes()).toEqual([]);
  expect(await tossClips()).toHaveLength(1);
  await page.locator(".room-tools [data-sound-toggle]").click();
  await reset();
  await page.clock.runFor(500);
  expect(await tossClips()).toHaveLength(2);
  expect((await tossClips())[1]!.offset).toBeGreaterThanOrEqual(1.5);
  expect((await tossClips())[1]!.offset).toBeLessThan(2);
  await page.evaluate(() => window.audioProbe.setVisibility("hidden"));
  await page.clock.runFor(500);
  expect(await tossClips()).toHaveLength(2);
  await page.evaluate(() => window.audioProbe.setVisibility("visible"));
  await page.clock.runFor(500);
  await expect(page.locator(".coin-toss-stage")).not.toHaveClass(/is-tossing/);
  expect(await tossClips()).toHaveLength(2);
  expect(await page.evaluate(() => window.audioProbe.clipCancellations)).toBe(
    cancellationsBeforeToss + 2,
  );
  await reset();
  await page.clock.runFor(1000);
  expect(await notes()).toEqual([]);
  expect(await tossClips()).toHaveLength(2);

  await updateRoom({
    status: "betting",
    round_number: payload.room.round_number + 1,
    closes_at: await page.evaluate(() => Date.now() + 10000),
  });
  expect(await startClips()).toHaveLength(3);
  await reset();
  await page.clock.runFor(2000);
  expect(await notes()).toEqual([1000, 1000]);
  await page.clock.resume();
  // Leave through the room's back button (the site header is hidden in rooms).
  await page.getByRole("link", { name: "Back to lobby", exact: true }).click();
  await expect(page).toHaveURL(server.url + "/lobby");
  await reset();
  await page.clock.runFor(2000);
  expect(await notes()).toEqual([]);

  await page.goto(server.url + "/admin");
  await expect(page.locator(".admin-side")).toBeVisible();
  await page.getByRole("button", { name: /Switch to .* mode/ }).click();
  await page
    .locator(".admin-side")
    .getByRole("link", { name: "Rooms", exact: true })
    .click();
  await expect(page).toHaveURL(server.url + "/admin/rooms");
  await page.getByRole("button", { name: "Switch to light mode" }).click();
  expect(await notes()).toEqual([]);
  expect(await page.evaluate(() => window.audioProbe.contexts)).toBe(0);
  await expect(page.locator("[data-sound-toggle]")).toHaveCount(0);

  await page.goto(server.url + "/login");
  await expect(page.locator(".auth-sound-toggle")).toBeVisible();
  await page.goto(server.url + "/admin/login");
  await expect(page.locator("[data-sound-toggle]")).toHaveCount(0);

  const limited = await browser.newContext();
  await limited.addInitScript(() => {
    Object.defineProperty(window, "AudioContext", { value: undefined });
    Storage.prototype.getItem = () => {
      throw new Error("Storage blocked");
    };
    Storage.prototype.setItem = () => {
      throw new Error("Storage blocked");
    };
  });
  const limitedPage = await limited.newPage();
  limitedPage.on("pageerror", (error) => errors.push(error.message));
  await limitedPage.goto(server.url + "/login");
  await limitedPage.locator("[data-sound-toggle]").click();
  await expect(limitedPage.locator("[data-sound-toggle]")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await limitedPage.locator("[data-sound-toggle]").click();
  await expect(limitedPage.locator("[data-sound-toggle]")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(errors).toEqual([]);
  console.log(
    "Audio activation, click/navigation deduplication, mute persistence, per-second countdown, coin toss playback and cancellation, waiting/restart, hidden tabs, room cleanup, admin silence and unavailable audio/storage passed.",
  );
} finally {
  await browser?.close();
  await server.stop();
}
