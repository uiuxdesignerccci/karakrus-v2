import { chromium, expect as baseExpect } from "@playwright/test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { startTestServer } from "../helpers/server.ts";
import { chip, placeChip } from "../helpers/room.ts";

const server = await startTestServer();
const db = new DatabaseSync(join(server.dataDir, "game.sqlite"), {
  readOnly: true,
});
const expect = baseExpect.configure({ timeout: 15000 });
const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH ||
    (existsSync("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
      ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
      : chromium.executablePath()),
  headless: true,
  args: ["--no-sandbox"],
});
try {
  const admin = await browser.newContext(),
    player = await browser.newContext(),
    zero = await browser.newContext();
  for (const [context, username] of [
    [admin, "admin"],
    [player, "player"],
    [zero, "player_zero"],
  ] as const) {
    const response = await context.request.post(server.url + "/api/login", {
      headers: { "X-KK-Portal": username === "admin" ? "admin" : "player" },
      data:
        username === "admin"
          ? { email: "admin@local.invalid", password: "MidnightAdmin123!" }
          : { email: `${username}@local.invalid`, password: "MidnightPlayer123!" },
    });
    expect(response.status()).toBe(200);
  }
  const created = await admin.request.post(server.url + "/api/admin/rooms", {
    headers: { "X-KK-Portal": "admin" },
    data: {
      name: "Joined players",
      subtitle: "",
      duration: 5,
      min_bet: 100,
      max_bet: 10000,
      game_mode: "algorithm",
    },
  });
  expect(created.status()).toBe(201);
  const { id } = await created.json();
  const page = await player.newPage(),
    duplicate = await player.newPage(),
    second = await zero.newPage(),
    host = await admin.newPage();
  const errors: string[] = [];
  for (const p of [page, duplicate, second, host]) {
    p.setDefaultTimeout(15000);
    p.on("pageerror", (e) => errors.push(e.message));
  }
  await page.goto(server.url + `/rooms/${id}`);
  const joined = page.locator(".room-overlay-notes > .player-requirement");
  await expect(joined).toContainText("1/2 players counted this round");
  await expect(joined).toContainText("1 more player needed before tossing");
  await duplicate.goto(server.url + `/rooms/${id}`);
  await expect(
    duplicate.locator(".room-overlay-notes > .player-requirement"),
  ).toContainText("1/2 players counted this round");
  await duplicate.close();
  const action = async (action: string) => {
    const response = await admin.request.post(
      server.url + `/api/admin/rooms/${id}/action`,
      {
        headers: { "X-KK-Portal": "admin" },
        data: { action },
      },
    );
    expect(response.status()).toBe(200);
  };
  await action("start");
  // Betting stays open while the room waits for players.
  await expect(joined).toContainText("Betting remains open", {
    timeout: 15000,
  });
  expect((await placeChip(page, "kara", 1)).status()).toBe(201);
  await expect(
    page.getByText("1 coins on KARA.", { exact: true }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(joined).toContainText("Waiting for 1 more player");
  await page.screenshot({ path: "/tmp/kara-waiting-players-mobile.png" });
  await page
    .getByRole("button", { name: "Enter room fullscreen", exact: true })
    .click();
  await expect(joined).toBeVisible();
  await expect(joined).toContainText("Waiting for 1 more player");
  await page.screenshot({ path: "/tmp/kara-waiting-players-fullscreen.png" });
  await page
    .getByRole("button", { name: "Exit room fullscreen", exact: true })
    .click();
  await second.goto(server.url + `/rooms/${id}`);
  await expect(chip(second, 1)).toBeVisible();
  await expect(joined).toContainText("2/2 players counted this round");
  await expect(joined).toContainText("Betting countdown in progress");
  await second.goto(server.url + "/lobby");
  await expect(joined).toContainText("Waiting for 1 more player", {
    timeout: 15000,
  });
  await host.goto(server.url + `/admin/rooms/${id}`);
  await host
    .getByRole("button", { name: "Edit settings", exact: true })
    .click();
  await host
    .getByLabel("Minimum players before tossing", { exact: true })
    .fill("1");
  await host
    .getByRole("button", { name: "Save player minimum", exact: true })
    .click();
  await expect(host.getByRole("dialog")).toHaveCount(0);
  await expect(joined).toContainText("1/1 players counted this round");
  await expect(joined).toContainText("Betting countdown in progress");
  await expect(page.locator(".outcome-effect")).toHaveCount(1, {
    timeout: 20000,
  });
  expect(
    (await (await player.request.get(server.url + `/api/rooms/${id}`)).json())
      .room.round_number,
  ).toBe(1);
  const liveResponse = await admin.request.post(
    server.url + "/api/admin/rooms",
    {
      headers: { "X-KK-Portal": "admin" },
      data: {
        name: "Live presence",
        subtitle: "",
        duration: 5,
        min_bet: 100,
        max_bet: 10000,
      },
    },
  );
  expect(liveResponse.status()).toBe(201);
  const live = await liveResponse.json();
  await page.goto(server.url + `/rooms/${live.id}`);
  await expect(joined).toContainText("1/2 players counted this round");
  // The player count stays on screen in room fullscreen.
  await page
    .getByRole("button", { name: "Enter room fullscreen", exact: true })
    .click();
  await expect(joined).toContainText("1/2 players counted this round");
  await expect(joined).toBeVisible();
  await page
    .getByRole("button", { name: "Exit room fullscreen", exact: true })
    .click();
  await second.goto(server.url + `/rooms/${live.id}`);
  const remaining = second.locator(".room-overlay-notes > .player-requirement");
  await expect(remaining).toContainText("2/2 players counted this round");
  expect(
    (
      await admin.request.post(
        server.url + `/api/admin/rooms/${live.id}/action`,
        {
          headers: { "X-KK-Portal": "admin" },
          data: { action: "start" },
        },
      )
    ).status(),
  ).toBe(200);
  expect(
    (
      await player.request.post(server.url + `/api/rooms/${live.id}/bets`, {
        data: { side: "kara", amount: 100 },
      })
    ).status(),
  ).toBe(201);
  await page.goto(server.url + "/lobby");
  // Navigation can discard the response to a keepalive request; verify server-side departure.
  await expect
    .poll(
      () =>
        db
          .prepare(
            "SELECT COUNT(*) n FROM room_presence WHERE room_id=? AND user_id=(SELECT id FROM users WHERE username='player')",
          )
          .get(live.id)!.n,
    )
    .toBe(0);
  await expect(remaining).toContainText("2/2 players counted this round");
  await expect(remaining).toContainText(
    "Players with bets in this round still count after leaving.",
  );
  await expect
    .poll(
      async () =>
        (
          await (
            await zero.request.get(server.url + `/api/rooms/${live.id}`)
          ).json()
        ).room.status,
    )
    .toBe("closed");
  await second.screenshot({ path: "/tmp/kara-departed-bettor-count.png" });
  expect(errors).toEqual([]);
  console.log(
    "PASS: distinct present players and departed bettors, betting while waiting, no-coin players, departure, countdown restart, admin minimum edit, mobile display, and same-round settlement.",
  );
} catch (problem) {
  console.error(server.output());
  throw problem;
} finally {
  await browser.close();
  db.close();
  await server.stop();
}
