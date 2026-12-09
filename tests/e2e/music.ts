import { chromium, expect as baseExpect } from "@playwright/test";
import { existsSync } from "node:fs";
import { startTestServer } from "../helpers/server.ts";

declare global {
  interface Window {
    portalMusic?: HTMLAudioElement;
    musicPlayCalls: number;
  }
}

const server = await startTestServer();
const expect = baseExpect.configure({ timeout: 15000 });
const musicPath = "public/audio/background-music.mp3";
const bundled = existsSync(musicPath);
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
  await context.addInitScript(() => {
    const NativeAudio = window.Audio;
    window.musicPlayCalls = 0;
    window.Audio = function (src?: string) {
      const audio = new NativeAudio(src);
      if (src?.includes("background-music")) {
        window.portalMusic = audio;
        const play = audio.play.bind(audio);
        audio.play = () => {
          window.musicPlayCalls++;
          return play();
        };
      }
      return audio;
    } as typeof Audio;
  });
  for (const admin of [false, true]) {
    const login = await context.request.post(server.url + "/api/login", {
      headers: { "X-KK-Portal": admin ? "admin" : "player" },
      data: admin
        ? { email: "admin@local.invalid", password: "MidnightAdmin123!" }
        : { email: "player@local.invalid", password: "MidnightPlayer123!" },
    });
    expect(login.ok()).toBe(true);
  }
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (/hydration/i.test(message.text())) errors.push(message.text());
  });
  await page.route("**/audio/background-music.mp3", (route) =>
    route.fulfill({
      path: bundled
        ? musicPath
        : "public/audio/mixkit-balin-in-casino-roulette-2071.wav",
      contentType: bundled ? "audio/mpeg" : "audio/wav",
    }),
  );
  const playing = () =>
    page.evaluate(() => !!window.portalMusic && !window.portalMusic.paused);
  const controls = () =>
    page.getByRole("button", {
      name: "Background music controls",
      exact: true,
    });
  await page.goto(server.url + "/lobby");
  await expect(controls()).toBeVisible();
  expect(await page.evaluate(() => window.portalMusic === undefined)).toBe(
    true,
  );
  await page
    .getByRole("button", { name: "Mute sound effects", exact: true })
    .click();
  await expect.poll(playing).toBe(true);
  expect(await page.evaluate(() => window.portalMusic!.volume)).toBe(0.25);
  expect(await page.evaluate(() => window.portalMusic!.loop)).toBe(true);
  expect(
    await page.evaluate(() => localStorage.getItem("kk-sound-muted")),
  ).toBe("true");
  await controls().click();
  const slider = page.getByRole("slider", { name: "Background music volume" });
  await expect(slider).toHaveValue("50");
  await slider.press("End");
  await expect(slider).toHaveValue("100");
  await expect
    .poll(() => page.evaluate(() => window.portalMusic!.volume))
    .toBe(0.5);
  await slider.press("Home");
  await expect.poll(playing).toBe(false);
  await slider.press("End");
  await expect.poll(playing).toBe(true);
  await page
    .getByRole("button", { name: "Mute background music", exact: true })
    .click();
  await expect.poll(playing).toBe(false);
  await page
    .getByRole("button", { name: "Unmute sound effects", exact: true })
    .click();
  expect(await playing()).toBe(false);
  expect(
    await page.evaluate(() => localStorage.getItem("kk-music-muted")),
  ).toBe("true");
  await controls().click();
  await page
    .getByRole("button", { name: "Unmute background music", exact: true })
    .click();
  await expect.poll(playing).toBe(true);
  const calls = await page.evaluate(() => window.musicPlayCalls);
  const original = await page.evaluateHandle(() => window.portalMusic);
  await page
    .locator(".site-nav")
    .getByRole("link", { name: "Invitations", exact: true })
    .click();
  await expect(page).toHaveURL(server.url + "/invitations");
  expect(await playing()).toBe(true);
  expect(await original.evaluate((audio) => audio === window.portalMusic)).toBe(
    true,
  );
  expect(await page.evaluate(() => window.musicPlayCalls)).toBe(calls);
  await page
    .locator(".site-nav")
    .getByRole("link", { name: "Lobby", exact: true })
    .click();
  await page.locator('a[href="/rooms/1"]').first().click();
  await expect(page).toHaveURL(server.url + "/rooms/1");
  await expect.poll(playing).toBe(false);
  await expect(controls()).toHaveCount(0);
  await expect(page.locator(".stage-top [data-sound-toggle]")).toBeVisible();
  await page
    .locator(".site-nav")
    .getByRole("link", { name: "Lobby", exact: true })
    .click();
  await expect.poll(playing).toBe(true);
  expect(await original.evaluate((audio) => audio === window.portalMusic)).toBe(
    true,
  );
  await page.getByRole("link", { name: "Admin console", exact: true }).click();
  await expect(page.locator(".admin-side")).toBeVisible();
  await expect.poll(playing).toBe(false);
  await expect(controls()).toHaveCount(0);
  await page
    .getByRole("link", { name: "Open player portal", exact: true })
    .click();
  await expect.poll(playing).toBe(true);
  await controls().click();
  await page
    .getByRole("button", { name: "Mute background music", exact: true })
    .click();
  await page.reload();
  await expect(controls()).toBeVisible();
  await controls().click();
  await expect(
    page.getByRole("button", { name: "Unmute background music", exact: true }),
  ).toBeVisible();
  await expect(slider).toHaveValue("100");
  expect(await playing()).toBe(false);
  expect(await page.evaluate(() => window.portalMusic === undefined)).toBe(
    true,
  );
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Open menu", exact: true }).click();
  await controls().click();
  await expect(slider).toBeVisible();
  expect(
    await slider.evaluate((input) => {
      const box = input.getBoundingClientRect();
      return box.left >= 0 && box.right <= innerWidth;
    }),
  ).toBe(true);
  await page.screenshot({ path: "/tmp/kara-music-controls-mobile.png" });
  await page.goto(server.url + "/login");
  await expect(controls()).toBeVisible();
  await page.goto(server.url + "/admin/login");
  await expect(controls()).toHaveCount(0);
  expect(await page.evaluate(() => window.portalMusic === undefined)).toBe(
    true,
  );
  expect(errors).toEqual([]);
  console.log(
    `Music controls: gesture activation, looping, independent mute, volume/zero, persistence, seamless navigation, room/admin exclusion and mobile layout passed (${bundled ? "bundled MP3" : "WAV fixture; Pixabay MP3 is not bundled"}).`,
  );
} finally {
  await browser?.close();
  await server.stop();
}
