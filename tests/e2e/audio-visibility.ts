import { chromium, expect as baseExpect } from "@playwright/test";
import { existsSync } from "node:fs";
import { startTestServer } from "../helpers/server.ts";
import { addAudioProbe } from "../helpers/audio.ts";

declare global {
  interface Window {
    visibilityMusic?: HTMLAudioElement;
  }
}

const expect = baseExpect.configure({ timeout: 15000 });
const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH ||
    (existsSync("/usr/bin/chromium")
      ? "/usr/bin/chromium"
      : chromium.executablePath()),
  headless: true,
  args: ["--autoplay-policy=user-gesture-required"],
});
try {
  for (const enabled of [true, false]) {
    const server = await startTestServer(undefined, "", {
      NUXT_PUBLIC_BACKGROUND_AUDIO_ENABLED: String(enabled),
    });
    const context = await browser.newContext();
    try {
      await addAudioProbe(context);
      await context.addInitScript(() => {
        const NativeAudio = window.Audio;
        window.Audio = function (src?: string) {
          const audio = new NativeAudio(src);
          if (src?.includes("background-music")) window.visibilityMusic = audio;
          return audio;
        } as typeof Audio;
      });
      const login = await context.request.post(server.url + "/api/login", {
        data: { email: "player@local.invalid", password: "MidnightPlayer123!" },
      });
      expect(login.ok()).toBe(true);
      const page = await context.newPage();
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(server.url + "/lobby");
      const howTo = page
        .locator(".site-nav")
        .getByRole("button", { name: "How to play", exact: true });
      const playing = () =>
        page.evaluate(
          () => !!window.visibilityMusic && !window.visibilityMusic.paused,
        );
      await howTo.click();
      await expect.poll(playing).toBe(true);
      await expect
        .poll(() => page.evaluate(() => window.audioProbe.notes.length))
        .toBe(1);
      await page.keyboard.press("Escape");
      await page.evaluate(() => window.audioProbe.setVisibility("hidden"));
      expect(await playing()).toBe(enabled);
      await howTo.click();
      await page.keyboard.press("Escape");
      expect(await page.evaluate(() => window.audioProbe.notes.length)).toBe(
        enabled ? 2 : 1,
      );
      await page.evaluate(() => window.audioProbe.setVisibility("visible"));
      await expect.poll(playing).toBe(true);
      await page
        .getByRole("button", { name: "Background music controls", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Mute background music", exact: true })
        .click();
      await page.evaluate(() => {
        window.audioProbe.setVisibility("hidden");
        window.audioProbe.setVisibility("visible");
      });
      expect(await playing()).toBe(false);

      // A long-running toss checks cancellation and suppression of timer-driven effects.
      const payload = await (
        await context.request.get(server.url + "/api/rooms/1")
      ).json();
      const now = Date.now();
      Object.assign(payload.room, {
        status: "closed",
        game_mode: "algorithm",
        stream_provider: "off",
        staff_stream_provider: "off",
        toss_started_at: now,
        toss_reveals_at: now + 30000,
        coin_faces: ["kara", "krus", "kara"],
      });
      await page.route("**/api/rooms/1", (route) =>
        route.fulfill({ json: payload }),
      );
      const at = new Date();
      await page.clock.install({ time: at });
      await page.clock.pauseAt(at);
      await page.goto(server.url + "/rooms/1");
      await expect(page.locator(".room-view")).toBeVisible();
      await page.locator(".room-tools [data-sound-toggle]").click();
      await page.locator(".room-tools [data-sound-toggle]").click();
      const tosses = () =>
        page.evaluate(
          () =>
            window.audioProbe.clips.filter((clip) => clip.duration > 10).length,
        );
      await expect
        .poll(async () => {
          await page.clock.runFor(100);
          return tosses();
        })
        .toBe(1);
      const cancellations = await page.evaluate(
        () => window.audioProbe.clipCancellations,
      );
      await page.evaluate(() => window.audioProbe.setVisibility("hidden"));
      expect(
        await page.evaluate(() => window.audioProbe.clipCancellations),
      ).toBe(cancellations + (enabled ? 0 : 1));
      await page.clock.runFor(500);
      expect(await tosses()).toBe(1);
      await page.evaluate(() => window.audioProbe.setVisibility("visible"));
      await page.clock.runFor(100);
      expect(await tosses()).toBe(enabled ? 1 : 2);
      expect(errors).toEqual([]);
      console.log(
        `Background audio ${enabled}: music pause/resume, mute, effect suppression and active toss cancellation passed.`,
      );
    } finally {
      await context.close();
      await server.stop();
    }
  }
} finally {
  await browser.close();
}
