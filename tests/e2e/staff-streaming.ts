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
context.setDefaultTimeout(15000);
const errors: string[] = [];
context.on("page", (page) =>
  page.on("pageerror", (error) => errors.push(error.message)),
);
try {
  await context.addInitScript(() => {
    const state = window as unknown as {
      __rtcCreated: number;
      __rtcClosed: number;
      __blockStaffPlay: boolean;
      RTCPeerConnection: unknown;
    };
    state.__rtcCreated = state.__rtcClosed = 0;
    state.__blockStaffPlay = true;
    const originalPlay = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      if (
        this.getAttribute("aria-label")?.includes("staff") &&
        state.__blockStaffPlay
      ) {
        state.__blockStaffPlay = false;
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
          .querySelectorAll<HTMLVideoElement>('video[aria-label*="staff"]')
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
      status: route.request().url().includes("staff_error") ? 503 : 200,
      contentType: "application/sdp",
      body: "fixture",
      headers: { "Access-Control-Allow-Origin": server.url },
    }),
  );
  for (const admin of [true, false]) {
    const response = await context.request.post(server.url + "/api/login", {
      headers: { "X-KK-Portal": admin ? "admin" : "player" },
      data: {
        ...(admin ? { email: "admin@local.invalid" } : { email: "player@local.invalid" }),
        password: admin ? "MidnightAdmin123!" : "MidnightPlayer123!",
      },
    });
    expect(response.ok()).toBeTruthy();
  }
  const coinConfig = {
    stream_provider: "srs",
    srs_whep_url:
      "https://stream.example.com/rtc/v1/whep/?app=live&stream=room1",
  };
  async function saveCoin(provider: string) {
    const response = await context.request.put(
      server.url + "/api/admin/rooms/1/stream",
      {
        headers: { "X-KK-Portal": "admin" },
        data: { ...coinConfig, stream_provider: provider },
      },
    );
    expect(response.ok()).toBeTruthy();
  }
  await saveCoin("srs");
  const admin = await context.newPage(),
    player = await context.newPage();
  await admin.goto(server.url + "/admin/rooms/1");
  await player.goto(server.url + "/rooms/1");
  const staff = player.getByRole("region", {
    name: "Staff stream",
    exact: true,
  });
  const coin = player.locator(".stream:not(.staff-stream)");
  await expect(staff).toHaveCount(0);
  await expect
    .poll(() =>
      coin.locator("video").evaluate((el: HTMLVideoElement) => el.paused),
    )
    .toBe(false);
  const fullWidth = (await coin.boundingBox())!.width;
  async function openStreaming() {
    await admin
      .getByRole("button", { name: "Edit settings", exact: true })
      .click();
    await admin.getByRole("tab", { name: "Streaming", exact: true }).click();
  }
  await expect(
    admin.getByRole("heading", { name: "Staff streaming", exact: true }),
  ).toHaveCount(0);
  await openStreaming();
  const staffUrl = admin.getByLabel("Staff SRS WebRTC playback URL", {
    exact: true,
  });
  await staffUrl.fill(
    "https://stream.example.com/rtc/v1/whep/?app=live&stream=room1_staff",
  );
  async function selectStaff(label: string) {
    await admin
      .getByRole("combobox", { name: "Staff source", exact: true })
      .click();
    await admin.getByRole("option", { name: label, exact: true }).click();
    await admin
      .getByRole("button", {
        name: "Save staff streaming settings",
        exact: true,
      })
      .click();
  }
  const created = () =>
    player.evaluate(
      () => (window as unknown as { __rtcCreated: number }).__rtcCreated,
    );
  const closed = () =>
    player.evaluate(
      () => (window as unknown as { __rtcClosed: number }).__rtcClosed,
    );
  const originalCoin = await coin.locator("video").elementHandle();
  await selectStaff("SRS · Live only");
  await expect(staff).toBeVisible();
  await admin
    .getByRole("dialog")
    .getByRole("button", { name: "Close", exact: true })
    .click();
  await expect(
    admin.getByRole("region", { name: "Staff stream", exact: true }),
  ).toBeVisible();
  await openStreaming();
  const video = staff.locator("video");
  await expect(video).not.toHaveAttribute("controls");
  await expect(video).toHaveJSProperty("disablePictureInPicture", true);
  await expect(video).toHaveJSProperty("disableRemotePlayback", true);
  await expect(coin.locator("video")).toHaveJSProperty(
    "disablePictureInPicture",
    true,
  );
  await expect(
    staff.getByRole("button", { name: /Pause|Rewind|Go Live|Watch delayed/ }),
  ).toHaveCount(0);
  await expect(staff.locator("input[type=range]")).toHaveCount(0);
  await expect(
    staff.getByRole("button", { name: "Play staff stream", exact: true }),
  ).toBeVisible();
  expect(await video.evaluate((el: HTMLVideoElement) => el.muted)).toBe(true);
  await staff
    .getByRole("button", { name: "Play staff stream", exact: true })
    .click();
  await expect
    .poll(() => video.evaluate((el: HTMLVideoElement) => el.paused))
    .toBe(false);
  await expect(staff.getByRole("status")).toHaveCount(0);
  expect(await originalCoin!.evaluate((el) => el.isConnected)).toBe(true);
  expect(await created()).toBe(2);
  expect(await closed()).toBe(0);
  await expect(staff.getByRole("button", { name: /mute/i })).toHaveCount(0);
  await expect(staff.locator(".stream-actions")).toHaveCount(0);
  await video.evaluate((el: HTMLVideoElement) => {
    el.muted = false;
  });
  await expect
    .poll(() => video.evaluate((el: HTMLVideoElement) => el.muted))
    .toBe(true);
  await video.evaluate((el: HTMLVideoElement) => el.pause());
  await expect
    .poll(() => video.evaluate((el: HTMLVideoElement) => el.paused))
    .toBe(false);
  // A browser-blocked resume must leave a Play action and recover on tab return.
  await player.evaluate(() => {
    (window as unknown as { __blockStaffPlay: boolean }).__blockStaffPlay =
      true;
  });
  await video.evaluate((el: HTMLVideoElement) => el.pause());
  await expect(
    staff.getByRole("button", { name: "Play staff stream", exact: true }),
  ).toBeVisible();
  await player.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange")),
  );
  await expect
    .poll(() => video.evaluate((el: HTMLVideoElement) => el.paused))
    .toBe(false);
  await expect(
    staff.getByRole("button", { name: "Play staff stream", exact: true }),
  ).toHaveCount(0);
  expect(await created()).toBe(2);
  const originalStaff = await video.elementHandle();
  // Main audio changes must not touch the staff connection.
  await coin.getByRole("button", { name: "Unmute", exact: true }).click();
  await expect(coin.locator("video")).toHaveJSProperty("muted", false);
  await coin.getByRole("button", { name: "Mute", exact: true }).click();
  await expect(coin.locator("video")).toHaveJSProperty("muted", true);
  expect(await originalStaff!.evaluate((el) => el.isConnected)).toBe(true);
  await expect(
    coin.getByRole("button", { name: /Pause|Rewind|Go Live|Watch delayed/ }),
  ).toHaveCount(0);
  // Staff changes and failures must leave the new coin player mounted.
  const currentCoin = await coin.locator("video").elementHandle();
  await staffUrl.fill(
    "https://stream.example.com/rtc/v1/whep/?app=live&stream=staff_error",
  );
  await admin
    .getByRole("button", { name: "Save staff streaming settings", exact: true })
    .click();
  await expect(staff.getByRole("alert")).toContainText(
    "streaming service returned an error",
  );
  await expect(
    staff.getByRole("button", { name: "Watch delayed video", exact: true }),
  ).toHaveCount(0);
  await staff
    .getByRole("button", { name: "Retry staff stream", exact: true })
    .click();
  await expect.poll(created).toBe(4);
  expect(await currentCoin!.evaluate((el) => el.isConnected)).toBe(true);
  await staffUrl.fill(
    "https://stream.example.com/rtc/v1/whep/?app=live&stream=room1_staff",
  );
  await admin
    .getByRole("button", { name: "Save staff streaming settings", exact: true })
    .click();
  await expect
    .poll(() => video.evaluate((el: HTMLVideoElement) => el.paused))
    .toBe(false);
  // Equal-height 3:1 panels, full-height muted staff video, and no overflow.
  for (const width of [1440, 390, 320]) {
    await player.setViewportSize({ width, height: 1000 });
    const mainBox = (await coin.boundingBox())!,
      staffBox = (await staff.boundingBox())!;
    expect(Math.abs(mainBox.height - staffBox.height)).toBeLessThan(1);
    expect(Math.abs(mainBox.width / staffBox.width - 3)).toBeLessThan(0.05);
    expect(staffBox.x).toBeGreaterThan(mainBox.x + mainBox.width);
    const videoBox = (await video.boundingBox())!;
    expect(Math.abs(videoBox.height - (staffBox.height - 2))).toBeLessThan(1);
    expect(await video.evaluate((el: HTMLVideoElement) => el.muted)).toBe(true);
    expect(
      await player.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await player.screenshot({
      path: `/tmp/kara-staff-${width}.png`,
      fullPage: true,
    });
  }
  await admin.setViewportSize({ width: 390, height: 1000 });
  await expect(
    admin.getByRole("button", {
      name: "Save staff streaming settings",
      exact: true,
    }),
  ).toBeVisible();
  await admin.screenshot({
    path: "/tmp/kara-staff-admin-mobile.png",
    fullPage: true,
    animations: "disabled",
  });
  await expect
    .poll(() =>
      admin
        .getByRole("dialog")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    )
    .toBe(true);
  // Staff remains live even when the coin source is Off.
  await saveCoin("off");
  await expect(coin).toHaveAttribute("data-provider", "off");
  await expect
    .poll(() => video.evaluate((el: HTMLVideoElement) => el.paused))
    .toBe(false);
  const beforeOff = await closed();
  await selectStaff("Off · Hidden");
  await expect(staff).toHaveCount(0);
  await expect.poll(closed).toBe(beforeOff + 1);
  await expect(staffUrl).toHaveValue(
    "https://stream.example.com/rtc/v1/whep/?app=live&stream=room1_staff",
  );
  await player.setViewportSize({ width: 1440, height: 1100 });
  expect(Math.abs((await coin.boundingBox())!.width - fullWidth)).toBeLessThan(
    1,
  );
  // Re-enable and leave the room: all media connections must be released.
  await selectStaff("SRS · Live only");
  await expect
    .poll(() => video.evaluate((el: HTMLVideoElement) => el.paused))
    .toBe(false);
  await player.locator(".breadcrumb").click();
  await expect.poll(async () => (await created()) - (await closed())).toBe(0);
  expect(errors).toEqual([]);
  console.log(
    "Staff live-only playback, recovery, independent controls, persistence, cleanup and desktop/mobile layout passed.",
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
