// Opt-in integration against a running Docker stack and an active OBS/synthetic source.
import { chromium, expect } from "@playwright/test";
import { startTestServer } from "../helpers/server.ts";

const mediaOrigin = process.env.STREAM_MEDIA_ORIGIN;
if (!mediaOrigin)
  throw new Error(
    "Set STREAM_MEDIA_ORIGIN to your running streaming HTTPS origin.",
  );
const channel = process.env.STREAM_MEDIA_CHANNEL || "room1";
const publishToken = process.env.STREAM_MEDIA_PUBLISH_TOKEN;
const server = await startTestServer();
const browser = await chromium.launch({
  headless: true,
  args: [
    "--disable-features=LocalNetworkAccessChecks",
    "--autoplay-policy=no-user-gesture-required",
  ],
});
const context = await browser.newContext({ ignoreHTTPSErrors: true });
const publishers: { stop: () => Promise<void> }[] = [];
async function publish(stream: string, width: number, height: number) {
  const page = await context.newPage();
  await page.goto(mediaOrigin!);
  const sdp = await page.evaluate(
    async ({ width, height }) => {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d")!;
      const timer = setInterval(() => {
        ctx.fillStyle = "#244833";
        ctx.fillRect(0, 0, width, height);
        ctx.fillStyle = "white";
        ctx.font = "48px sans-serif";
        ctx.fillText(String(Date.now()), 20, 80);
      }, 1000 / 30);
      const media = canvas.captureStream(30);
      const audio = new AudioContext({ sampleRate: 48000 });
      await audio.resume();
      const oscillator = audio.createOscillator();
      const destination = audio.createMediaStreamDestination();
      oscillator.connect(destination);
      oscillator.start();
      media.addTrack(destination.stream.getAudioTracks()[0]!);
      const peer = new RTCPeerConnection();
      for (const track of media.getTracks()) {
        const transceiver = peer.addTransceiver(track, {
          direction: "sendonly",
          streams: [media],
        });
        if (track.kind === "video") {
          const codecs = RTCRtpSender.getCapabilities("video")!.codecs.filter(
            (codec) => codec.mimeType.toLowerCase() === "video/h264",
          );
          if (!codecs.length)
            throw new Error("Chromium requires H.264 support.");
          transceiver.setCodecPreferences(codecs);
        }
      }
      Object.assign(window, { __publisher: peer });
      window.addEventListener("pagehide", () => {
        clearInterval(timer);
        peer.close();
        media.getTracks().forEach((track) => track.stop());
        oscillator.stop();
        void audio.close();
      });
      await peer.setLocalDescription(await peer.createOffer());
      return peer.localDescription!.sdp;
    },
    { width, height },
  );
  const response = await context.request.post(
    `${mediaOrigin}/rtc/v1/whip/?app=live&stream=${stream}`,
    {
      headers: {
        Authorization: `Bearer ${publishToken}`,
        "Content-Type": "application/sdp",
      },
      data: sdp,
    },
  );
  expect(response.status()).toBe(201);
  const location = new URL(response.headers().location!, mediaOrigin);
  expect(location.origin).toBe(new URL(mediaOrigin!).origin);
  const publisher = {
    async stop() {
      for (const authorization of ["", "Bearer wrong-token"]) {
        const denied = await context.request.delete(location.href, {
          headers: { Authorization: authorization },
        });
        expect(denied.status()).toBe(401);
      }
      // The public playback route must not bypass publishing deletion auth.
      const playbackDelete = new URL(location);
      playbackDelete.pathname = "/rtc/v1/whep/";
      expect((await context.request.delete(playbackDelete.href)).status()).toBe(
        405,
      );
      const deleted = await context.request.delete(location.href, {
        headers: { Authorization: `Bearer ${publishToken}` },
      });
      expect(deleted.ok()).toBeTruthy();
      await page.close();
      publishers.splice(publishers.indexOf(publisher), 1);
    },
  };
  publishers.push(publisher);
  await page.evaluate(
    async (sdp) => {
      const { __publisher: peer } = window as unknown as {
        __publisher: RTCPeerConnection;
      };
      await peer.setRemoteDescription({ type: "answer", sdp });
    },
    await response.text(),
  );
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            (window as unknown as { __publisher: RTCPeerConnection })
              .__publisher.connectionState,
        ),
      { timeout: 15000 },
    )
    .toBe("connected");
  return publisher;
}
try {
  // Check the real proxy before browser routing can mask CORS failures.
  for (const path of [
    `/rtc/v1/whep/?app=live&stream=${channel}`,
    `/rtc/v1/whip/?app=live&stream=${channel}`,
  ]) {
    const preflight = await context.request.fetch(mediaOrigin + path, {
      method: "OPTIONS",
      headers: {
        Origin: server.url,
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type",
      },
    });
    expect(preflight.status()).toBe(204);
    expect(preflight.headers()["access-control-allow-methods"]).toContain(
      "POST",
    );
    expect(preflight.headers()["access-control-allow-headers"]).toMatch(
      /content-type/i,
    );
  }
  // The disposable Nuxt server uses a random port. Adapt only CORS for its origin;
  // production must configure APP_ORIGIN correctly. Certificates are ignored here only.
  await context.route(mediaOrigin + "/**", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      headers: {
        ...response.headers(),
        "access-control-allow-origin": server.url,
      },
    });
  });
  if (publishToken) {
    for (const authorization of ["", "Bearer wrong-token"]) {
      const denied = await context.request.post(
        `${mediaOrigin}/rtc/v1/whip/?app=live&stream=${channel}`,
        { headers: { Authorization: authorization }, data: "invalid SDP" },
      );
      expect(denied.status()).toBe(401);
    }
    for (const path of ["/api/v1/streams/", "/rtc/v1/publish/"]) {
      expect((await context.request.get(mediaOrigin + path)).status()).toBe(
        404,
      );
    }
    await publish(channel, 1920, 1080);
    await publish(`${channel}_staff`, 1280, 720);
  }
  await context.request.post(server.url + "/api/login", {
    headers: { "X-KK-Portal": "admin" },
    data: { email: "admin@local.invalid", password: "MidnightAdmin123!" },
  });
  const settings = await context.request.put(
    server.url + "/api/admin/rooms/1/stream",
    {
      headers: { "X-KK-Portal": "admin" },
      data: {
        stream_provider: "srs",
        srs_whep_url: `${mediaOrigin}/rtc/v1/whep/?app=live&stream=${channel}`,
      },
    },
  );
  expect(settings.ok()).toBeTruthy();
  const staffSettings = await context.request.put(
    server.url + "/api/admin/rooms/1/staff-stream",
    {
      headers: { "X-KK-Portal": "admin" },
      data: {
        staff_stream_provider: "srs",
        staff_srs_whep_url: `${mediaOrigin}/rtc/v1/whep/?app=live&stream=${channel}_staff`,
      },
    },
  );
  expect(staffSettings.ok()).toBeTruthy();
  await context.request.post(server.url + "/api/login", {
    data: { email: "player@local.invalid", password: "MidnightPlayer123!" },
  });
  const page = await context.newPage();
  page.on("console", (message) => {
    if (["error", "warning"].includes(message.type()))
      console.log(message.text());
  });
  page.on("pageerror", (error) => console.log("Player error:", error.message));
  await page.goto(server.url + "/rooms/1");
  const video = page.locator(".stream:not(.staff-stream) video");
  const staffVideo = page.locator(".staff-stream video");
  await expect
    .poll(() => video.evaluate((el: HTMLVideoElement) => el.videoWidth), {
      timeout: 30000,
    })
    .toBeGreaterThan(0);
  await expect
    .poll(() => staffVideo.evaluate((el: HTMLVideoElement) => el.currentTime), {
      timeout: 15000,
    })
    .toBeGreaterThan(0);
  expect(await staffVideo.evaluate((el: HTMLVideoElement) => el.muted)).toBe(
    true,
  );
  expect(await staffVideo.evaluate((el: HTMLVideoElement) => el.controls)).toBe(
    false,
  );
  await expect
    .poll(() => video.evaluate((el: HTMLVideoElement) => el.currentTime), {
      timeout: 15000,
    })
    .toBeGreaterThan(0);
  await expect(video).not.toHaveAttribute("controls");
  await expect(
    page.getByRole("button", { name: /Pause|Rewind|Go Live|Watch delayed/ }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Unmute", exact: true }).click();
  await expect(video).toHaveJSProperty("muted", false);
  await page.getByRole("button", { name: "Mute", exact: true }).click();
  await expect(video).toHaveJSProperty("muted", true);
  await video.evaluate((el: HTMLVideoElement) => el.pause());
  await expect
    .poll(() => video.evaluate((el: HTMLVideoElement) => el.paused))
    .toBe(false);
  await page.screenshot({ path: "/tmp/kara-streaming-live.png" });
  console.log(
    "Both SRS live feeds, staff mute, main audio toggle and live-only controls passed. Physical camera latency was not measured.",
  );
} catch (error) {
  for (const page of context
    .pages()
    .filter((page) => page.url().startsWith(server.url))) {
    console.log(await page.locator(".streams").innerText());
    console.log(
      await page
        .locator(".stream:not(.staff-stream) video")
        .evaluate((el: HTMLVideoElement) => ({
          time: el.currentTime,
          paused: el.paused,
          ready: el.readyState,
          error: el.error?.message,
          seekable: Array.from({ length: el.seekable.length }, (_, i) => [
            el.seekable.start(i),
            el.seekable.end(i),
          ]),
          buffered: Array.from({ length: el.buffered.length }, (_, i) => [
            el.buffered.start(i),
            el.buffered.end(i),
          ]),
        })),
    );
  }
  throw error;
} finally {
  try {
    for (const publisher of [...publishers]) await publisher.stop();
  } finally {
    await context.close();
    await browser.close();
    await server.stop();
  }
}
