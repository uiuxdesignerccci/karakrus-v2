import { chromium, expect as baseExpect } from "@playwright/test";
import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { startTestServer } from "../helpers/server.ts";
import { placeChip, sideCard } from "../helpers/room.ts";

const server = await startTestServer();
const db = new DatabaseSync(join(server.dataDir, "game.sqlite"));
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
    args: ["--no-sandbox"],
  });
  const admin = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  const player = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  const peer = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  db.prepare(
    "INSERT INTO users(username,password,first_name,last_name,birthdate,email,verified) SELECT 'effect-peer',password,'Effect','Peer','1990-01-01','effect-peer@local.invalid',1 FROM users WHERE username='player'",
  ).run();
  for (const [context, username] of [
    [admin, "admin"],
    [player, "player"],
    [peer, "effect-peer"],
  ] as const) {
    const response = await context.request.post(server.url + "/api/login", {
      headers: { "X-KK-Portal": username === "admin" ? "admin" : "player" },
      data:
        username === "admin"
          ? { email: "admin@local.invalid", password: "MidnightAdmin123!" }
          : { email: `${username}@local.invalid`, password: "MidnightPlayer123!" },
    });
    expect(response.ok()).toBe(true);
  }
  // Exercise the effect independently of GPU availability; 3D has its own regression.
  for (const context of [player, peer]) {
    context.setDefaultTimeout(15000);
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
  }
  const page = await player.newPage();
  const other = await peer.newPage();
  const errors: string[] = [];
  for (const current of [page, other])
    current.on("pageerror", (error) => errors.push(error.message));
  async function action(id: number, command: string, extra: object = {}) {
    const room = (
      await (
        await admin.request.get(server.url + `/api/rooms/${id}`, {
          headers: { "X-KK-Portal": "admin" },
        })
      ).json()
    ).room;
    const response = await admin.request.post(
      server.url + `/api/admin/rooms/${id}/action`,
      {
        headers: { "X-KK-Portal": "admin" },
        data: { action: command, round_number: room.round_number, ...extra },
      },
    );
    expect(response.ok()).toBe(true);
  }
  async function create(game_mode = "live", visibility = "public") {
    const response = await admin.request.post(server.url + "/api/admin/rooms", {
      headers: { "X-KK-Portal": "admin" },
      data: {
        name: "Personal result effects",
        subtitle: "",
        game_mode,
        visibility,
        min_players: visibility === "vip" ? 1 : 2,
        duration: game_mode === "algorithm" ? 5 : 300,
        min_bet: 100,
        max_bet: 10000,
        auto_toss_delay: 5,
      },
    });
    expect(response.status()).toBe(201);
    return (await response.json()).id as number;
  }
  async function bet(id: number, side: string, context = player) {
    const response = await context.request.post(
      server.url + `/api/rooms/${id}/bets`,
      { data: { side, amount: 100 } },
    );
    expect(response.status()).toBe(201);
  }
  async function finish(id: number, result = "kara") {
    db.prepare("UPDATE rooms SET closes_at=? WHERE id=?").run(
      Date.now() - 1,
      id,
    );
    await action(id, "settle", { result });
  }
  const id = await create();
  await page.goto(server.url + `/rooms/${id}`);
  await other.goto(server.url + `/rooms/${id}`);
  await action(id, "start");
  await expect(sideCard(page, "kara", 1)).toBeEnabled();
  expect((await placeChip(page, "kara", 1)).status()).toBe(201);
  await bet(id, "krus", peer);
  await finish(id);
  await expect(page.locator(".outcome-effect")).toHaveAttribute(
    "data-outcome",
    "win",
  );
  await expect(other.locator(".outcome-effect")).toHaveAttribute(
    "data-outcome",
    "loss",
  );
  await expect(page.locator(".reward-coin")).toHaveCount(24);
  await expect(page.locator(".outcome-popper")).toHaveCount(0);
  await expect(other.locator(".outcome-loss-ring")).toHaveCount(2);
  await expect(other.locator(".reward-coin")).toHaveCount(0);
  await expect(page.locator(".outcome-effect")).toContainText("1.9");
  await expect(page.locator(".outcome-effect")).toHaveCSS("opacity", "1");
  await page.screenshot({ path: "/tmp/kara-personal-win.png" });
  await page
    .locator(".outcome-card")
    .screenshot({ path: "/tmp/kara-personal-win-card.png" });
  await other.screenshot({ path: "/tmp/kara-personal-loss.png" });
  await other.emulateMedia({ reducedMotion: "reduce" });
  await expect(other.locator(".outcome-particles")).toHaveCSS(
    "display",
    "none",
  );
  await expect(other.locator(".outcome-card")).toHaveCSS(
    "animation-name",
    "none",
  );
  await other.emulateMedia({ reducedMotion: "no-preference" });
  const originalEffect = await page.locator(".outcome-effect").elementHandle();
  await player.request.post(server.url + `/api/rooms/${id}/messages`, {
    data: { text: "Refresh the settled round" },
  });
  expect(await originalEffect!.evaluate((effect) => effect.isConnected)).toBe(
    true,
  );
  await expect(page.locator(".outcome-effect")).toHaveCount(0, {
    timeout: 5000,
  });
  await expect(other.locator(".outcome-effect")).toHaveCount(0, {
    timeout: 5000,
  });
  await player.request.post(server.url + `/api/rooms/${id}/messages`, {
    data: { text: "No repeated effect" },
  });
  await expect(page.locator(".outcome-effect")).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".room-id-meta")).toContainText("001");
  await expect(page.locator(".outcome-effect")).toHaveCount(0);

  await action(id, "start");
  await bet(id, "kara", peer);
  await finish(id);
  await expect(other.locator(".outcome-effect")).toHaveAttribute(
    "data-outcome",
    "win",
  );
  await expect(page.locator(".outcome-effect")).toHaveCount(0);
  await action(id, "start");
  await expect(other.locator(".outcome-effect")).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page
    .getByRole("button", { name: "Enter room fullscreen", exact: true })
    .click();
  await bet(id, "krus");
  await finish(id);
  await expect(page.locator(".outcome-effect")).toHaveAttribute(
    "data-outcome",
    "loss",
  );
  await expect(page.locator(".outcome-effect")).toHaveCSS("opacity", "1");
  await page.screenshot({
    path: "/tmp/kara-personal-empty-side-loss-mobile.png",
  });
  expect(
    await page.locator(".outcome-card").evaluate((card) => {
      const bounds = card.getBoundingClientRect();
      return (
        bounds.left >= 0 &&
        bounds.right <= innerWidth &&
        bounds.top >= 0 &&
        bounds.bottom <= innerHeight
      );
    }),
  ).toBe(true);
  await page
    .getByRole("button", { name: "Dismiss result", exact: true })
    .click();
  await expect(page.locator(".outcome-effect")).toHaveCount(0);
  await page
    .getByRole("button", { name: "Exit room fullscreen", exact: true })
    .click();
  await expect
    .poll(() => page.evaluate(() => document.fullscreenElement === null))
    .toBe(true);

  await action(id, "start");
  await page.setViewportSize({ width: 844, height: 390 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page
    .getByRole("button", { name: "Enter room fullscreen", exact: true })
    .click();
  await bet(id, "kara");
  await bet(id, "krus", peer);
  await finish(id);
  await expect(page.locator(".outcome-effect")).toHaveAttribute(
    "data-outcome",
    "win",
  );
  await expect(page.locator(".outcome-effect")).toHaveCSS(
    "animation-name",
    "none",
  );
  expect(
    await page.locator(".outcome-card").evaluate((card) => {
      const bounds = card.getBoundingClientRect();
      return (
        bounds.left >= 0 &&
        bounds.right <= innerWidth &&
        bounds.top >= 0 &&
        bounds.bottom <= innerHeight
      );
    }),
  ).toBe(true);
  await expect(page.locator(".outcome-particles")).toHaveCSS("display", "none");
  expect(
    await page
      .locator(".outcome-effect")
      .evaluate((effect) => !effect.contains(document.activeElement)),
  ).toBe(true);
  expect(
    await page
      .locator(".outcome-effect")
      .evaluate(
        (effect) =>
          !document.fullscreenElement ||
          document.fullscreenElement.contains(effect),
      ),
  ).toBe(true);
  await page
    .getByRole("button", { name: "Dismiss result", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Exit room fullscreen", exact: true })
    .click();
  await page.emulateMedia({ reducedMotion: "no-preference" });

  const virtual = await create("algorithm");
  await page.goto(server.url + `/rooms/${virtual}`);
  await other.goto(server.url + `/rooms/${virtual}`);
  await expect(page.locator(".outcome-effect")).toHaveCount(0);
  await action(virtual, "auto_start");
  await bet(virtual, "kara");
  await bet(virtual, "krus", peer);
  await expect(page.locator(".outcome-effect")).toHaveCount(1, {
    timeout: 20000,
  });
  await expect(other.locator(".outcome-effect")).toHaveCount(1);
  const state = await (
    await player.request.get(server.url + `/api/rooms/${virtual}`)
  ).json();
  await expect(page.locator(".outcome-effect")).toHaveAttribute(
    "data-outcome",
    state.personal_result.outcome,
  );
  await expect(page.locator(".coin-toss-stage")).not.toHaveClass(/is-tossing/);
  const winnerPage = state.personal_result.outcome === "win" ? page : other;
  await winnerPage.screenshot({ path: "/tmp/kara-personal-virtual.png" });
  await page.keyboard.press("Escape");
  await expect(page.locator(".outcome-effect")).toHaveCount(0);
  await expect(page.locator(".room-id-meta")).toContainText("002");
  await expect(other.locator(".outcome-effect")).toHaveCount(0);
  await action(virtual, "final");

  const vip = await create("live", "vip");
  const uid = Number(
    db.prepare("SELECT id FROM users WHERE username='player'").get()!.id,
  );
  const invitation = async (command: string) => {
    const response = await admin.request.post(
      server.url + `/api/admin/rooms/${vip}/invitations`,
      {
        headers: { "X-KK-Portal": "admin" },
        data: { user_id: uid, action: command },
      },
    );
    expect(response.ok()).toBe(true);
  };
  await invitation("invite");
  expect(
    (
      await player.request.post(server.url + `/api/invitations/${vip}`, {
        data: { action: "accept" },
      })
    ).ok(),
  ).toBe(true);
  await page.goto(server.url + `/rooms/${vip}`);
  await action(vip, "start");
  await bet(vip, "kara");
  await invitation("revoke");
  await expect(
    page.getByText("Your access ends after this round settles.", {
      exact: false,
    }),
  ).toBeVisible();
  await finish(vip);
  await expect(page.getByText("Your VIP room access has ended.")).toBeVisible();
  await expect(page.locator(".outcome-effect")).toHaveAttribute(
    "data-outcome",
    "win",
  );
  await expect(page.locator(".outcome-effect")).toContainText("0.95");
  expect(errors).toEqual([]);
  console.log(
    "Personal win/loss effects, no-bet and replay suppression, dismissal, fullscreen, reduced motion, auto toss and revoked VIP access passed.",
  );
} catch (error) {
  for (const context of browser?.contexts() ?? [])
    for (const page of context.pages()) {
      await page
        .screenshot({
          path: `/tmp/kara-personal-failure-${page.url().includes("/rooms/") ? "room" : "other"}.png`,
        })
        .catch(() => {});
    }
  console.log(server.output());
  throw error;
} finally {
  await browser?.close();
  db.close();
  await server.stop();
}
