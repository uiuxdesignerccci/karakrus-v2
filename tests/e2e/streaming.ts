import { chromium, expect } from "@playwright/test";
import { existsSync } from "node:fs";
import { startTestServer } from "../helpers/server.ts";

const server = await startTestServer();
const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH ||
    (existsSync("/usr/bin/chromium")
      ? "/usr/bin/chromium"
      : chromium.executablePath()),
  headless: true,
  args: ["--no-sandbox"],
});
const context = await browser.newContext({
  viewport: { width: 1440, height: 1100 },
});
const errors: string[] = [];
context.on("page", (page) =>
  page.on("pageerror", (error) => errors.push(error.message)),
);
context.setDefaultTimeout(15000);
try {
  await context.addInitScript(() => {
    const state = window as unknown as {
      __rtcCreated: number;
      __rtcClosed: number;
      __blockMainPlay: boolean;
      RTCPeerConnection: unknown;
    };
    state.__rtcCreated = state.__rtcClosed = 0;
    state.__blockMainPlay = true;
    const originalPlay = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      if (
        this.getAttribute("aria-label")?.includes("coin toss") &&
        state.__blockMainPlay
      ) {
        state.__blockMainPlay = false;
        return Promise.reject(
          new DOMException("Fixture autoplay blocked", "NotAllowedError"),
        );
      }
      return originalPlay.call(this);
    };
    state.RTCPeerConnection = class {
      localDescription: { type: string; sdp: string } | null = null;
      ontrack: ((event: { streams: MediaStream[] }) => void) | null = null;
      stream?: MediaStream;
      timer?: ReturnType<typeof setInterval>;
      closed = false;
      constructor() {
        state.__rtcCreated++;
      }
      addTransceiver() {}
      async createOffer() {
        return { type: "offer", sdp: "fixture" };
      }
      async setLocalDescription(offer: { type: string; sdp: string }) {
        this.localDescription = offer;
      }
      async setRemoteDescription() {
        // Real browser media playback from a synthetic live source, without a camera/server.
        document
          .querySelectorAll<HTMLVideoElement>('video[aria-label*="coin toss"]')
          .forEach((el) => {
            el.autoplay = false;
          });
        const canvas = document.createElement("canvas");
        canvas.width = 160;
        canvas.height = 240;
        const ctx = canvas.getContext("2d")!;
        const draw = () => {
          ctx.fillStyle = "#244833";
          ctx.fillRect(0, 0, 160, 240);
          ctx.fillStyle = "#ffffff";
          ctx.fillText(`Live ${Date.now()}`, 8, 120);
        };
        draw();
        this.stream = canvas.captureStream(10);
        this.timer = setInterval(draw, 100);
        this.ontrack?.({ streams: [this.stream] });
      }
      close() {
        if (this.closed) return;
        this.closed = true;
        state.__rtcClosed++;
        clearInterval(this.timer);
        this.stream?.getTracks().forEach((track) => track.stop());
      }
    };
  });
  await context.route("https://stream.example.com/**", (route) =>
    route.fulfill({
      status: route.request().url().includes("main_error") ? 503 : 200,
      contentType: "application/sdp",
      body: "fixture",
      headers: { "Access-Control-Allow-Origin": server.url },
    }),
  );
  for (const isAdmin of [true, false]) {
    const response = await context.request.post(server.url + "/api/login", {
      headers: { "X-KK-Portal": isAdmin ? "admin" : "player" },
      data: {
        ...(isAdmin
          ? { email: "admin@local.invalid" }
          : { email: "player@local.invalid" }),
        password: isAdmin ? "MidnightAdmin123!" : "MidnightPlayer123!",
      },
    });
    expect(response.ok()).toBeTruthy();
  }
  const admin = await context.newPage(),
    player = await context.newPage();
  await admin.goto(server.url + "/admin/rooms/1");
  await player.goto(server.url + "/rooms/1");
  const coin = player.locator(".stream:not(.staff-stream)");
  const video = coin.locator("video");
  await expect(coin).toHaveAttribute("data-provider", "off");
  await expect(
    admin.getByLabel("YouTube video URL", { exact: true }),
  ).toHaveCount(0);
  await expect(
    admin.getByLabel("HLS / video URL", { exact: true }),
  ).toHaveCount(0);
  await expect(
    admin.getByRole("heading", { name: "Coin-toss streaming", exact: true }),
  ).toHaveCount(0);
  async function openStreaming() {
    await admin
      .getByRole("button", { name: "Edit settings", exact: true })
      .click();
    await admin.getByRole("tab", { name: "Streaming", exact: true }).click();
  }
  await openStreaming();
  const url = admin.getByLabel("SRS WebRTC playback URL", { exact: true });
  const liveUrl =
    "https://stream.example.com/rtc/v1/whep/?app=live&stream=room1";
  await url.fill(liveUrl);
  async function save() {
    await admin
      .getByRole("button", { name: "Save streaming settings", exact: true })
      .click();
  }
  async function select(label: string) {
    await admin
      .getByRole("combobox", { name: "Active source", exact: true })
      .click();
    await expect(admin.getByRole("option")).toHaveCount(2);
    await admin.getByRole("option", { name: label, exact: true }).click();
    await save();
  }
  await select("SRS · Live only");
  await expect(coin).toHaveAttribute("data-provider", "srs");
  await expect(
    coin.getByRole("button", { name: "Play", exact: true }),
  ).toBeVisible();
  await coin.getByRole("button", { name: "Play", exact: true }).click();
  await expect
    .poll(() => video.evaluate((el: HTMLVideoElement) => el.paused))
    .toBe(false);
  await expect(video).not.toHaveAttribute("controls");
  await expect(video).toHaveJSProperty("muted", true);
  await expect(
    coin.getByRole("button", { name: /Pause|Rewind|Go Live|Watch delayed/ }),
  ).toHaveCount(0);
  await expect(coin.getByRole("slider")).toHaveCount(0);
  await coin.getByRole("button", { name: "Unmute", exact: true }).click();
  await expect(video).toHaveJSProperty("muted", false);
  await coin.getByRole("button", { name: "Mute", exact: true }).click();
  await expect(video).toHaveJSProperty("muted", true);
  await video.evaluate((el: HTMLVideoElement) => el.pause());
  await expect
    .poll(() => video.evaluate((el: HTMLVideoElement) => el.paused))
    .toBe(false);
  await player.evaluate(() => {
    (window as unknown as { __blockMainPlay: boolean }).__blockMainPlay = true;
  });
  await video.evaluate((el: HTMLVideoElement) => el.pause());
  await expect(
    coin.getByRole("button", { name: "Play", exact: true }),
  ).toBeVisible();
  await player.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange")),
  );
  await expect
    .poll(() => video.evaluate((el: HTMLVideoElement) => el.paused))
    .toBe(false);
  await admin
    .getByRole("dialog")
    .getByRole("button", { name: "Close", exact: true })
    .click();
  await admin
    .getByRole("button", { name: "Start betting", exact: true })
    .click();
  await expect(
    admin.getByRole("button", { name: "Edit settings", exact: true }),
  ).toBeEnabled();
  await admin
    .getByRole("button", { name: "Edit settings", exact: true })
    .click();
  await expect(admin.getByLabel("Room name", { exact: true })).toBeDisabled();
  await expect(
    admin.getByRole("button", { name: "Save room settings", exact: true }),
  ).toBeDisabled();
  await admin.getByRole("tab", { name: "Streaming", exact: true }).click();
  const original = await video.elementHandle();
  await url.fill(liveUrl + "_main_error");
  await save();
  await expect(coin.getByRole("alert")).toContainText(
    "streaming service returned an error",
  );
  expect(await original!.evaluate((el) => el.isConnected)).toBe(false);
  const created = () =>
    player.evaluate(
      () => (window as unknown as { __rtcCreated: number }).__rtcCreated,
    );
  const closed = () =>
    player.evaluate(
      () => (window as unknown as { __rtcClosed: number }).__rtcClosed,
    );
  const beforeRetry = await created();
  await coin.getByRole("button", { name: "Retry", exact: true }).click();
  await expect.poll(created).toBe(beforeRetry + 1);
  await expect(coin.getByRole("alert")).toBeVisible();
  await select("Off · Standby");
  await expect(video).toHaveCount(0);
  await expect(url).toHaveValue(liveUrl + "_main_error");
  await url.fill(liveUrl);
  await select("SRS · Live only");
  await expect
    .poll(() => video.evaluate((el: HTMLVideoElement) => el.paused))
    .toBe(false);
  await player.locator(".breadcrumb").click();
  await expect.poll(async () => (await created()) - (await closed())).toBe(0);
  await admin.setViewportSize({ width: 390, height: 844 });
  await expect(
    admin.getByRole("button", { name: "Save streaming settings", exact: true }),
  ).toBeVisible();
  expect(errors).toEqual([]);
  console.log(
    "Live-only settings, audio, autoplay recovery, active-round switching, Retry and cleanup passed.",
  );
} catch (error) {
  console.log("Page errors:", errors);
  for (const page of context.pages())
    console.log(page.url(), await page.locator("body").innerText());
  throw error;
} finally {
  await context.close();
  await browser.close();
  await server.stop();
}
