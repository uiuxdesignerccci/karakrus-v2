import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { startTestServer } from "../helpers/server.ts";

const snapshot: string = JSON.parse(
  readFileSync(
    new URL("../fixtures/coin-detection-snapshot.json", import.meta.url),
    "utf8",
  ),
).snapshot;
const sessions = new Map<string, object>();
let proposal = false;
let backend = "yolox";
let capturedAt = Date.now();
const evidence = {
  winner: "kara",
  model: "a".repeat(64),
  coins: [
    { side: "kara", confidence: 0.99, box: [0.05, 0.2, 0.25, 0.4] },
    { side: "krus", confidence: 0.99, box: [0.35, 0.2, 0.55, 0.4] },
    { side: "kara", confidence: 0.99, box: [0.65, 0.2, 0.85, 0.4] },
  ],
};
const detector = createServer(async (req, res) => {
  if (req.url === "/health") {
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        ready: true,
        backend,
        supported_modes:
          backend === "gemini" ? ["staff"] : ["staff", "automatic"],
      }),
    );
    return;
  }
  const id = req.url!.split("/").pop()!;
  if (req.method === "PUT") {
    for await (const _ of req) {
      /* Drain JSON body. */
    }
    sessions.set(id, {});
  }
  if (req.method === "DELETE") sessions.delete(id);
  res.setHeader("Content-Type", "application/json");
  res.end(
    JSON.stringify({
      status: proposal ? "proposed" : "waiting",
      message: proposal
        ? "Three coins detected."
        : "Ready. Toss all three coins now.",
      frame_age_ms: 0,
      ...(proposal
        ? {
            evidence:
              backend === "gemini"
                ? {
                    ...evidence,
                    backend,
                    model_name: "gemini-3.5-flash-lite",
                    model_version: "gemini-3.5-flash-lite",
                    captured_at: capturedAt,
                    coins: evidence.coins.map((c) => ({
                      ...c,
                      confidence: null,
                    })),
                  }
                : evidence,
            snapshot,
          }
        : {}),
    }),
  );
});
await new Promise<void>((resolve) => detector.listen(0, "127.0.0.1", resolve));
const server = await startTestServer(undefined, "", {
  COIN_DETECTOR_URL: `http://127.0.0.1:${(detector.address() as { port: number }).port}`,
  COIN_DETECTOR_TOKEN: "browser-test-detector-token-32-characters",
});
const db = new DatabaseSync(join(server.dataDir, "game.sqlite"));
const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH ||
    (existsSync("/usr/bin/chromium")
      ? "/usr/bin/chromium"
      : chromium.executablePath()),
  headless: true,
  args: ["--no-sandbox"],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const errors: string[] = [];
page.on("pageerror", (e) => errors.push(e.message));
page.setDefaultTimeout(15000);
async function openDetectionSettings() {
  const tab = page.getByRole("tab", { name: "AI detection", exact: true });
  // A server-rendered button can appear just before its click handler hydrates.
  await expect(async () => {
    if (!(await tab.isVisible()))
      await page
        .getByRole("button", { name: "Edit settings", exact: true })
        .click();
    await expect(tab).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15000 });
  await tab.click();
}
try {
  await page.goto(server.url + "/admin/login");
  await page
    .getByLabel("Email address", { exact: true })
    .fill("admin@local.invalid");
  await page.getByLabel("Password", { exact: true }).fill("MidnightAdmin123!");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(server.url + "/admin");
  db.prepare(
    "UPDATE rooms SET stream_provider='srs',srs_whep_url='https://camera.example.com/rtc/v1/whep/?app=live&stream=coins' WHERE id=1",
  ).run();
  // Playback failures are handled by the player; this check exercises detection UI, not media.
  await page.route("https://camera.example.com/**", (route) => route.abort());
  await page.goto(server.url + "/admin/rooms/1");
  await openDetectionSettings();
  await page
    .getByRole("combobox", { name: "Result detection", exact: true })
    .click();
  await page
    .getByRole("option", {
      name: "AI suggestion · Staff confirms",
      exact: true,
    })
    .click();
  await page.getByLabel("Left (%)", { exact: true }).fill("5");
  await page.getByLabel("Width (%)", { exact: true }).fill("90");
  await page
    .getByRole("button", { name: "Save detection settings", exact: true })
    .click();
  await expect(
    page.getByText("Detection settings saved.", { exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: "/tmp/kara-detection-settings.png",
    fullPage: true,
  });
  const settings = db
    .prepare(
      "SELECT coin_detection_mode,coin_detection_roi FROM rooms WHERE id=1",
    )
    .get()!;
  assert.equal(settings.coin_detection_mode, "staff");
  assert.deepEqual(
    JSON.parse(String(settings.coin_detection_roi)),
    [0.05, 0, 0.9, 1],
  );
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: "Start betting", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Betting in progress", exact: true }),
  ).toBeVisible();
  assert.equal(sessions.size, 0);
  db.prepare("UPDATE rooms SET closes_at=? WHERE id=1").run(Date.now() - 100);
  await expect(
    page.getByRole("heading", { name: "Waiting for toss", exact: true }),
  ).toBeVisible();
  proposal = true;
  await expect(
    page.getByRole("button", {
      name: "Review and confirm result",
      exact: true,
    }),
  ).toBeVisible();
  await page.screenshot({
    path: "/tmp/kara-detection-proposal.png",
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Review and confirm result", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Confirm and settle", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Start betting", exact: true }),
  ).toBeVisible();
  assert.equal(
    db.prepare("SELECT result FROM rooms WHERE id=1").get()!.result,
    "kara",
  );
  await openDetectionSettings();
  await page
    .getByRole("combobox", { name: "Result detection", exact: true })
    .click();
  await page
    .getByRole("option", {
      name: "Automatic · Five-second review",
      exact: true,
    })
    .click();
  await page
    .getByRole("button", { name: "Save detection settings", exact: true })
    .click();
  await expect(
    page.getByText("Detection settings saved.", { exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: "Start betting", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Betting in progress", exact: true }),
  ).toBeVisible();
  db.prepare("UPDATE rooms SET closes_at=? WHERE id=1").run(Date.now() - 100);
  await expect(
    page.getByText("Automatic settlement in", { exact: false }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Stop detection", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Detection stopped", exact: true }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page
    .getByRole("heading", { name: "Detection stopped", exact: true })
    .scrollIntoViewIfNeeded();
  await page.screenshot({
    path: "/tmp/kara-detection-mobile.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: /KARA wins/ }).click();
  await page
    .getByRole("button", { name: "Confirm & continue", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Start betting", exact: true }),
  ).toBeVisible();
  backend = "gemini";
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openDetectionSettings();
  await expect(
    page.getByText("Automatic settlement is unavailable with Gemini.", {
      exact: false,
    }),
  ).toBeVisible();
  await page
    .getByRole("combobox", { name: "Result detection", exact: true })
    .click();
  await expect(
    page.getByRole("option", {
      name: "Automatic · Five-second review",
      exact: true,
    }),
  ).toBeDisabled();
  await page
    .getByRole("option", {
      name: "AI suggestion · Staff confirms",
      exact: true,
    })
    .click();
  await page
    .getByRole("button", { name: "Save detection settings", exact: true })
    .click();
  await expect(
    page.getByText("Detection settings saved.", { exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  capturedAt = Date.now();
  await page
    .getByRole("button", { name: "Start betting", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Betting in progress", exact: true }),
  ).toBeVisible();
  db.prepare("UPDATE rooms SET closes_at=? WHERE id=1").run(Date.now() - 100);
  await expect(
    page.getByText(
      "Gemini suggestion · Check each face in the captured image before confirming.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(
    page.getByText("Automatic settlement in", { exact: false }),
  ).toHaveCount(0);
  await page.screenshot({
    path: "/tmp/kara-gemini-proposal.png",
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Review and confirm result", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Confirm and settle", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Start betting", exact: true }),
  ).toBeVisible();
  assert.deepEqual(errors, []);
  console.log(
    "PASS: detection settings/crop, staff/automatic YOLOX, Gemini staff confirmation, disabled Gemini automatic mode, manual fallback, mobile layout.",
  );
} catch (error) {
  await page.screenshot({
    path: "/tmp/kara-detection-failure.png",
    fullPage: true,
  });
  console.error("Browser errors:", errors);
  console.error("Visible tabs:", await page.getByRole("tab").allTextContents());
  throw error;
} finally {
  await browser.close();
  await server.stop(false);
  db.close();
  await server.stop();
  await new Promise<void>((resolve) => detector.close(() => resolve()));
}
