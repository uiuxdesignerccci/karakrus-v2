import { seedJoinedPlayers } from "../helpers/presence.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { request as httpRequest } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { startTestServer } from "../helpers/server.ts";
import {
  BIRTHDATE_ERROR,
  PASSWORD_REQUIREMENTS,
  PASSWORD_PERSONAL_INFORMATION_ERROR,
  latestRegistrationBirthdate,
} from "../../shared/utils/registration.ts";
let instance: Awaited<ReturnType<typeof startTestServer>>;
let db: DatabaseSync;
let base: string, admin: string, player: string, second: string;
before(async () => {
  instance = await startTestServer();
  db = new DatabaseSync(join(instance.dataDir, "game.sqlite"));
  base = instance.url + "/api";
});
after(async () => {
  db?.close();
  await instance?.stop();
});
async function call(path, body, cookie, method = body ? "POST" : "GET") {
  if (body?.action === "settle" && body.round_number === undefined) {
    const roomId = path.match(/rooms\/(\d+)/)?.[1];
    const current = await call(`/rooms/${roomId}`, undefined, cookie);
    body = { ...body, round_number: current.data.room.round_number };
  }
  const res = await fetch(base + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-KK-Portal":
        cookie?.startsWith("kk_admin_session=") ||
        body?.email === "admin@local.invalid"
          ? "admin"
          : "player",
      ...(cookie ? { cookie } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return {
    status: res.status,
    data: await res.json(),
    cookie: res.headers.get("set-cookie")?.split(";")[0],
  };
}
const expire = (id) =>
  db
    .prepare("UPDATE rooms SET closes_at=? WHERE id=?")
    .run(Date.now() - 100, id);
test("accounts: credentials, OTP verification, sessions, and access control", async () => {
  assert.equal(
    (await call("/login", { email: "admin@local.invalid", password: "bad" }))
      .status,
    401,
  );
  admin = (
    await call("/login", {
      email: "admin@local.invalid",
      password: "MidnightAdmin123!",
    })
  ).cookie;
  player = (
    await call("/login", { email: "player@local.invalid", password: "MidnightPlayer123!" })
  ).cookie;
  assert.ok(admin);
  assert.ok(player);
  assert.equal((await call("/admin/dashboard", undefined, player)).status, 403);
  assert.equal(
    (await call("/rooms/1/bets", { side: "kara", amount: 1000 })).status,
    401,
  );
  const signup = {
    password: "Orbit23!Delta",
    firstName: "Mia",
    lastName: "Cruz",
    birthdate: latestRegistrationBirthdate(),
    email: "mia@example.com",
  };
  const rejected = [
    { changes: { birthdate: "2020-01-01" }, error: BIRTHDATE_ERROR },
    {
      changes: { password: "a-strong-password" },
      error: PASSWORD_REQUIREMENTS,
    },
    {
      changes: { password: "Orbit23!mIa" },
      error: PASSWORD_PERSONAL_INFORMATION_ERROR,
    },
    {
      changes: { password: `Orbit23!${signup.birthdate.slice(0, 4)}` },
      error: PASSWORD_PERSONAL_INFORMATION_ERROR,
    },
  ];
  for (const { changes, error } of rejected) {
    const result = await call("/register", { ...signup, ...changes });
    assert.equal(result.status, 400);
    assert.deepEqual(result.data, { error });
  }
  assert.equal(
    db
      .prepare("SELECT COUNT(*) AS n FROM users WHERE email=?")
      .get(signup.email)!.n,
    0,
  );
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM otps").get()!.n, 0);
  assert.equal((await call("/register", signup)).status, 201);
  const code = /code (\d{6})/.exec(instance.output())?.[1];
  assert.match(code, /^\d{6}$/);
  assert.equal(
    (
      await call("/login", {
        email: signup.email,
        password: signup.password,
      })
    ).data.needsVerification,
    true,
  );
  assert.equal(
    (await call("/verify", { email: signup.email, code: "000000" }))
      .status,
    400,
  );
  const verified = await call("/verify", { email: signup.email, code });
  second = verified.cookie;
  assert.equal(verified.status, 200);
  assert.ok(second);
  assert.equal(
    (await call("/verify", { email: signup.email, code })).status,
    400,
  );
  assert.equal(
    (await call("/me", undefined, second)).data.user.balance,
    100000,
  );
});
test("room lifecycle: server-side betting window, atomic debits and exact proportional settlement", async () => {
  assert.equal(
    (await call("/admin/rooms/1/action", { action: "start" }, admin)).status,
    200,
  );
  assert.equal(
    (await call("/admin/rooms/1/action", { action: "start" }, admin)).status,
    400,
  );
  assert.equal(
    (
      await call(
        "/admin/rooms/1/action",
        { action: "settle", result: "kara" },
        admin,
      )
    ).status,
    400,
  );
  assert.equal(
    (await call("/rooms/1/bets", { side: "kara", amount: 100.5 }, player))
      .status,
    400,
  );
  assert.equal(
    (await call("/rooms/1/bets", { side: "kara", amount: 10000 }, player))
      .status,
    201,
  );
  assert.equal(
    (await call("/rooms/1/bets", { side: "krus", amount: 40000 }, player))
      .status,
    201,
  );
  assert.equal(
    (await call("/rooms/1/bets", { side: "kara", amount: 20000 }, second))
      .status,
    201,
  );
  const before = (await call("/me", undefined, second)).data.user.balance;
  assert.equal(
    (await call("/rooms/1/bets", { side: "krus", amount: 90000 }, second))
      .status,
    400,
  );
  assert.equal(
    (await call("/me", undefined, second)).data.user.balance,
    before,
  );
  await seedJoinedPlayers(db, 1);
  expire(1);
  assert.equal(
    (await call("/rooms/1/bets", { side: "kara", amount: 1000 }, player))
      .status,
    400,
  );
  assert.equal((await call("/rooms/1")).data.room.status, "closed");
  assert.equal(
    (
      await call(
        "/admin/rooms/1/action",
        { action: "settle", result: "kara" },
        player,
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await call(
        "/admin/rooms/1/action",
        { action: "settle", result: "kara" },
        admin,
      )
    ).status,
    200,
  );
  const bets1 = (await call("/rooms/1", undefined, player)).data.bets;
  const bets2 = (await call("/rooms/1", undefined, second)).data.bets;
  assert.equal(bets1.find((b) => b.side === "kara").payout, 22167);
  assert.equal(bets1.find((b) => b.side === "krus").payout, 0);
  assert.equal(bets2[0].payout, 44333);
  assert.equal(
    db.prepare("SELECT fee FROM rounds WHERE room_id=1").get().fee,
    3500,
  );
  assert.equal(
    (
      await call(
        "/admin/rooms/1/action",
        { action: "settle", result: "krus" },
        admin,
      )
    ).status,
    400,
  );
  assert.equal((await call("/me", undefined, player)).data.user.balance, 72167);
  assert.equal(
    (await call("/me", undefined, second)).data.user.balance,
    124333,
  );
});
test("breaks, final round announcements, empty-side losses and ended room lock", async () => {
  assert.equal(
    (await call("/admin/rooms/1/action", { action: "break" }, admin)).status,
    200,
  );
  assert.equal((await call("/rooms/1")).data.room.status, "break");
  assert.equal(
    (await call("/admin/rooms/1/action", { action: "final" }, admin)).status,
    200,
  );
  const room = (await call("/rooms/1")).data.room;
  assert.equal(room.final, 1);
  assert.equal(room.status, "betting");
  assert.equal(
    (await call("/rooms/1/bets", { side: "kara", amount: 1000 }, player))
      .status,
    201,
  );
  await seedJoinedPlayers(db, 1);
  expire(1);
  assert.equal(
    (
      await call(
        "/admin/rooms/1/action",
        { action: "settle", result: "krus" },
        admin,
      )
    ).status,
    200,
  );
  assert.equal((await call("/me", undefined, player)).data.user.balance, 71167);
  assert.equal(
    db
      .prepare("SELECT fee FROM rounds WHERE room_id=1 AND round_number=2")
      .get().fee,
    0,
  );
  assert.equal(
    (await call("/admin/rooms/1/action", { action: "start" }, admin)).status,
    400,
  );
  assert.equal(
    (await call("/admin/rooms/1/action", { action: "break" }, admin)).status,
    400,
  );
});
test("room creation, automatic timer, settings, security, and session invalidation", async () => {
  const body = {
    name: "Test table",
    subtitle: "An integration test",
    duration: 5,
    min_bet: 100,
    max_bet: 1000,
  };
  assert.equal(
    (await call("/admin/rooms", { ...body, duration: 0 }, admin)).status,
    400,
  );
  const created = await call("/admin/rooms", body, admin);
  assert.equal(created.status, 201);
  const id = created.data.id;
  assert.equal(
    (
      await call(
        "/admin/rooms/" + id,
        { ...body, name: "Updated table" },
        admin,
        "PUT",
      )
    ).status,
    200,
  );
  await seedJoinedPlayers(db, id);
  await call(`/admin/rooms/${id}/action`, { action: "start" }, admin);
  await new Promise((r) => setTimeout(r, 6100));
  assert.equal(
    db.prepare("SELECT status FROM rooms WHERE id=?").get(id).status,
    "closed",
  );
  assert.equal(
    (
      await call(
        "/admin/settings",
        { announcement: "Welcome to the club" },
        admin,
        "PUT",
      )
    ).status,
    200,
  );
  assert.equal(
    (await call("/config")).data.announcement,
    "Welcome to the club",
  );
  const response = await fetch(base + "/admin/settings", {
    method: "PUT",
    headers: {
      cookie: admin,
      "Content-Type": "application/json",
      Origin: "https://evil.example",
    },
    body: JSON.stringify({ announcement: "bad" }),
  });
  assert.equal(response.status, 403);
  const changed = await call(
    "/password",
    { currentPassword: "Orbit23!Delta", password: "Orbit45!Delta" },
    second,
  );
  assert.equal(changed.status, 200);
  assert.equal((await call("/me", undefined, second)).data.user, null);
  assert.ok((await call("/me", undefined, changed.cookie)).data.user);
  await call("/logout", {}, changed.cookie);
  assert.equal((await call("/me", undefined, changed.cookie)).data.user, null);
});

test("Nitro error contracts, request limits, and SSR output", async () => {
  const missing = await call("/does-not-exist");
  assert.equal(missing.status, 404);
  assert.deepEqual(missing.data, { error: "Endpoint not found." });
  const tooLarge = await fetch(base + "/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "x".repeat(17000) }),
  });
  assert.equal(tooLarge.status, 413);
  assert.equal(typeof (await tooLarge.json()).error, "string");
  const chunked = await new Promise<{ status: number; body: string }>(
    (resolve, reject) => {
      const request = httpRequest(
        base + "/login",
        { method: "POST", headers: { "Content-Type": "application/json" } },
        (response) => {
          let body = "";
          response.on("data", (chunk) => {
            body += chunk;
          });
          response.on("end", () =>
            resolve({ status: response.statusCode!, body }),
          );
        },
      );
      request.on("error", reject);
      request.write(JSON.stringify({ username: "x".repeat(17000) }));
      request.end();
    },
  );
  assert.equal(chunked.status, 413);
  assert.equal(typeof JSON.parse(chunked.body).error, "string");
  const malformed = await fetch(base + "/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{invalid",
  });
  assert.equal(malformed.status, 400);
  const html = await (await fetch(instance.url)).text();
  assert.match(html, /Three coins\./);
  assert.match(html, /The Golden Room/);
  assert.doesNotMatch(html, /MidnightAdmin123!/);
});

test("SSE publishes changes and disconnects cleanly", async () => {
  const controller = new AbortController();
  const response = await fetch(base + "/events", { signal: controller.signal });
  assert.match(
    response.headers.get("content-type") || "",
    /text\/event-stream/,
  );
  assert.equal(response.headers.get("x-accel-buffering"), "no");
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  const first = await reader.read();
  assert.match(decoder.decode(first.value), /event: update/);
  await call(
    "/admin/settings",
    { announcement: "SSE migration check" },
    admin,
    "PUT",
  );
  let received = "";
  while (!received.includes("event: update")) {
    const next = await reader.read();
    if (next.done) break;
    received += decoder.decode(next.value);
  }
  assert.match(received, /event: update/);
  controller.abort();
  await reader.cancel().catch(() => {});
  assert.equal((await call("/health")).status, 200);
});

test("database contents and sessions survive a Nitro restart", async () => {
  const original = (await call("/rooms")).data.rooms;
  const dataDir = instance.dataDir;
  db.close();
  await instance.stop(false);
  assert.notEqual(instance.child.signalCode, "SIGKILL");
  instance = await startTestServer(dataDir);
  db = new DatabaseSync(join(dataDir, "game.sqlite"));
  base = instance.url + "/api";
  const after = (await call("/rooms")).data.rooms;
  assert.ok(after.every((room) => room.joined_players === room.players && room.players_needed === Math.max(0, room.min_players - room.players)));
  const savedFields = ({ joined_players, players_needed, ...room }) => room;
  assert.deepEqual(after.map(savedFields), original.map(savedFields));
  assert.equal(
    (await call("/me", undefined, player)).data.user.email,
    "player@local.invalid",
  );
  assert.equal(
    (await call("/config")).data.announcement,
    "SSE migration check",
  );
});
