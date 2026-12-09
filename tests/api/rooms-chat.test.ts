import { seedJoinedPlayers } from "../helpers/presence.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { startTestServer } from "../helpers/server.ts";

// Independent scenarios run against disposable servers and real HTTP sessions.
test("VIP invitations, private responses, moderation, grace access, settlement and persistence", async () => {
  let server = await startTestServer();
  let db = new DatabaseSync(join(server.dataDir, "game.sqlite"));
  async function call(
    path: string,
    cookie = "",
    body?: object,
    method = body ? "POST" : "GET",
  ) {
    const response = await fetch(server.url + "/api" + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        "X-KK-Portal": cookie.startsWith("kk_admin_session")
          ? "admin"
          : "player",
        cookie,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return {
      status: response.status,
      data: await response.json(),
      cookie: response.headers.get("set-cookie")?.split(";")[0] || "",
    };
  }
  async function login(username: string, password: string, admin = false) {
    const response = await fetch(server.url + "/api/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-KK-Portal": admin ? "admin" : "player",
      },
      body: JSON.stringify(
        admin
          ? { email: "admin@local.invalid", password }
          : { email: username === "player" ? "player@local.invalid" : "second@example.com", password },
      ),
    });
    assert.equal(response.status, 200);
    return response.headers.get("set-cookie")!.split(";")[0]!;
  }
  const settings = {
    min_players: 1,
    name: "Private table",
    subtitle: "Invited players only",
    duration: 300,
    min_bet: 100,
    max_bet: 10000,
    stream_url: "https://example.com/private.m3u8",
    visibility: "vip",
  };
  try {
    const admin = await login("admin", "MidnightAdmin123!", true);
    const player = await login("player", "MidnightPlayer123!");
    const uid = Number(
      db.prepare("SELECT id FROM users WHERE username='player'").get()!.id,
    );
    // A second real session isolates invitation ownership without coupling to OTP tests.
    const secondId = Number(
      db
        .prepare(
          "INSERT INTO users(username,password,first_name,last_name,birthdate,email,verified) SELECT 'second',password,'Second','Player','1990-01-01','second@example.com',1 FROM users WHERE id=?",
        )
        .run(uid).lastInsertRowid,
    );
    const second = await login("second", "MidnightPlayer123!");
    const create = await call("/admin/rooms", admin, settings);
    assert.equal(create.status, 201);
    const id = create.data.id;
    const room = `/rooms/${id}`,
      adminRoom = `/admin/rooms/${id}`;
    const invite = (user_id: number, action = "invite") =>
      call(adminRoom + "/invitations", admin, { user_id, action });
    const messages = (cookie = player) => call(room + "/messages", cookie);
    const send = (text: unknown, cookie = player) =>
      call(room + "/messages", cookie, { text });
    const moderate = (action: string, extra: object) =>
      call(adminRoom + "/moderation", admin, { action, ...extra });
    const action = (action: string, result?: string) =>
      call(adminRoom + "/action", admin, {
        action,
        result,
        round_number: Number(
          db.prepare("SELECT round_number FROM rooms WHERE id=?").get(id)!
            .round_number,
        ),
      });
    const expire = () =>
      db
        .prepare("UPDATE rooms SET closes_at=? WHERE id=?")
        .run(Date.now() - 100, id);
    const bet = () =>
      call(room + "/bets", player, { side: "kara", amount: 100 });
    assert.equal(
      (await call("/admin/players?search=play", player)).status,
      403,
    );
    assert.ok(
      (await call("/admin/players?search=play", admin)).data.players.some(
        (p) => p.id === uid,
      ),
    );
    for (const cookie of ["", player, second]) {
      const locked = (await call("/rooms", cookie)).data.rooms.find(
        (r) => r.id === id,
      );
      assert.deepEqual(
        Object.keys(locked).sort(),
        ["id", "name", "subtitle", "visibility", "locked"].sort(),
      );
      assert.equal(locked.locked, true);
      assert.equal((await call(room, cookie)).status, 403);
      assert.equal((await messages(cookie)).status, cookie ? 403 : 401);
      const sse = await fetch(server.url + `/api/events?room=${id}`, {
        headers: { cookie },
      });
      assert.equal(sse.status, cookie ? 403 : 401);
    }
    assert.equal("stream_url" in (await call(room, admin)).data.room, false);
    assert.equal((await invite(uid)).status, 200);
    assert.equal((await invite(uid)).status, 409);
    assert.equal(
      (await call(`/invitations/${id}`, second, { action: "accept" })).status,
      404,
    );
    assert.equal((await call(room, player)).status, 403);
    assert.equal(
      (await call(`/invitations/${id}`, player, { action: "decline" })).status,
      200,
    );
    assert.equal((await invite(uid)).status, 200);
    assert.equal(
      (await call(`/invitations/${id}`, player, { action: "accept" })).status,
      200,
    );
    assert.equal(
      (await call(`/invitations/${id}`, player, { action: "accept" })).status,
      404,
    );
    assert.equal((await call(room, player)).data.room.access, "accepted");
    assert.equal(
      (await call("/invitations", second)).data.invitations.length,
      0,
    );
    assert.equal((await messages("")).status, 401);
    assert.equal((await send(" ")).status, 400);
    assert.equal((await send("a".repeat(501))).status, 400);
    assert.equal((await send(3)).status, 400);
    assert.equal(
      (await send("  <script>alert('text')</script>  ")).status,
      201,
    );
    let state = (await messages()).data;
    assert.equal(state.messages[0].text, "<script>alert('text')</script>");
    assert.equal(state.messages[0].name, "Alex Reyes");
    assert.equal("username" in state.messages[0], false);
    assert.equal("email" in state.messages[0], false);
    assert.equal(
      (await call("/rooms/1/messages", player)).data.messages.length,
      0,
    );
    assert.equal(
      (
        await call(adminRoom + "/moderation", player, {
          action: "mute",
          user_id: uid,
        })
      ).status,
      403,
    );
    assert.equal((await moderate("mute", { user_id: uid })).status, 200);
    assert.equal((await send("muted")).status, 403);
    assert.equal((await messages()).data.muted, true);
    assert.equal((await action("start")).status, 200);
    assert.equal(
      (
        await call(
          adminRoom,
          admin,
          { ...settings, visibility: "public" },
          "PUT",
        )
      ).status,
      400,
    );
    assert.equal((await bet()).status, 201); // A chat mute never blocks bets.
    const messageId = state.messages[0].id;
    assert.equal(
      (
        await call("/admin/rooms/1/moderation", admin, {
          action: "delete",
          message_id: messageId,
        })
      ).status,
      404,
    );
    assert.equal(
      (await moderate("delete", { message_id: messageId })).status,
      200,
    );
    assert.equal((await messages()).data.messages.length, 0);
    assert.equal((await messages(admin)).data.mutes[0].user_id, uid);
    assert.equal((await moderate("unmute", { user_id: uid })).status, 200);
    assert.equal((await send("back")).status, 201);
    assert.equal((await invite(uid, "revoke")).status, 200);
    assert.equal((await call(room, player)).data.room.access, "revoking");
    assert.equal((await bet()).status, 403);
    assert.equal((await send("watching until settlement")).status, 201);
    await seedJoinedPlayers(db, id);
    expire();
    assert.equal((await action("settle", "krus")).status, 200);
    assert.equal((await call(room, player)).status, 403);
    assert.equal((await send("after removal")).status, 403);
    assert.equal((await messages()).status, 403);
    assert.deepEqual((await call(room + "/settlement", player)).data.summary, {
      round_number: 1,
      amount: 100,
      payout: 0,
      result: "krus",
      outcome: "loss",
    });
    assert.equal((await call(room + "/settlement", second)).data.summary, null);
    assert.equal((await call(room + "/settlement")).status, 401);
    assert.equal((await invite(uid)).status, 200);
    assert.equal(
      (await call(`/invitations/${id}`, player, { action: "accept" })).status,
      200,
    );
    assert.equal((await call(room + "/settlement", player)).data.summary, null);
    assert.equal((await invite(uid, "revoke")).status, 200); // No unsettled bet: immediate.
    assert.equal((await call(room, player)).status, 403);
    assert.equal((await invite(uid)).status, 200);
    assert.equal(
      (await call(`/invitations/${id}`, player, { action: "accept" })).status,
      200,
    );
    // Normal winning settlement also completes removal atomically.
    assert.equal((await action("start")).status, 200);
    assert.equal((await bet()).status, 201);
    await invite(uid, "revoke");
    await seedJoinedPlayers(db, id);
    expire();
    await action("settle", "kara");
    assert.equal(
      (await call(room + "/settlement", player)).data.summary.payout,
      95,
    );
    await invite(uid);
    await call(`/invitations/${id}`, player, { action: "accept" });
    // Existing rows are bounded by the next real send, even after deletes/restarts.
    for (let i = 0; i < 105; i++)
      db.prepare(
        "INSERT INTO room_messages(room_id,user_id,text,created) VALUES(?,?,?,?)",
      ).run(id, uid, "history-" + i, Date.now());
    assert.equal((await send("last")).status, 201);
    state = (await messages()).data;
    assert.equal(state.messages.length, 100);
    assert.equal(state.messages.at(-1).text, "last");
    assert.equal(state.messages[0].text, "history-6");
    assert.equal((await send("fifth")).status, 201);
    assert.equal((await send("sixth")).status, 429);
    assert.equal((await send("independent-room", second)).status, 403);
    assert.equal(
      (await call("/rooms/1/messages", second, { text: "independent-room" }))
        .status,
      201,
    );
    await moderate("mute", { user_id: uid });
    const dataDir = server.dataDir;
    db.close();
    await server.stop(false);
    server = await startTestServer(dataDir);
    db = new DatabaseSync(join(dataDir, "game.sqlite"));
    assert.equal((await messages()).data.messages.length, 100);
    assert.equal((await messages()).data.muted, true);
    assert.equal((await call(room, player)).status, 200);
    assert.ok(
      db
        .prepare(
          "SELECT id FROM audit WHERE room_id=? AND action LIKE 'Completed access removal%'",
        )
        .get(id),
    );
    // Expired sessions must not recover chat through HTTP or a reconnect.
    db.prepare("UPDATE sessions SET expires=0 WHERE token=?").run(
      createHash("sha256").update(player.split("=")[1]!).digest("hex"),
    );
    assert.equal((await messages()).status, 401);
    const expiredStream = await fetch(server.url + `/api/events?room=${id}`, {
      headers: { cookie: player },
    });
    assert.equal(expiredStream.status, 401);
    assert.equal(
      (await call("/rooms", player)).data.rooms.find((r) => r.id === id).locked,
      true,
    );
    assert.equal(
      (await call("/admin/players?search=second", admin)).data.players[0].id,
      secondId,
    );
  } finally {
    db.close();
    await server.stop();
  }
});

test("chat SSE is room-scoped, has no content, and reconnects from persisted state", async () => {
  const server = await startTestServer();
  const controllers: AbortController[] = [];
  try {
    const login = await fetch(server.url + "/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "player@local.invalid",
        password: "MidnightPlayer123!",
      }),
    });
    const cookie = login.headers.get("set-cookie")!.split(";")[0]!;
    async function connect(room: number) {
      const controller = new AbortController();
      controllers.push(controller);
      const response = await fetch(server.url + `/api/events?room=${room}`, {
        headers: { cookie },
        signal: controller.signal,
      });
      assert.equal(response.status, 200);
      const reader = response.body!.getReader();
      await reader.read();
      return reader;
    }
    const first = await connect(1),
      second = await connect(2);
    async function nextEvent(
      reader: ReadableStreamDefaultReader<Uint8Array>,
      event: string,
    ) {
      let text = "";
      while (!text.includes(`event: ${event}`)) {
        const chunk = await reader.read();
        if (chunk.done) throw new Error("Stream closed");
        text += new TextDecoder().decode(chunk.value);
      }
      return text;
    }
    const chat = nextEvent(first, "chat");
    const sent = await fetch(server.url + "/api/rooms/1/messages", {
      method: "POST",
      headers: { cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ text: "private message contents" }),
    });
    assert.equal(sent.status, 201);
    const update = await chat;
    assert.ok(update.includes("data: {}"));
    assert.ok(!update.includes("private message"));
    const unrelated = await nextEvent(second, "heartbeat");
    assert.ok(!unrelated.includes("event: chat"));
    controllers[0]!.abort();
    const reconnected = await connect(1);
    assert.ok(reconnected);
    const history = await (
      await fetch(server.url + "/api/rooms/1/messages", { headers: { cookie } })
    ).json();
    assert.equal(history.messages[0].text, "private message contents");
  } finally {
    for (const controller of controllers) controller.abort();
    await server.stop();
  }
});

test("old SQLite databases upgrade without losing accounts, rooms or sessions", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "kara-old-schema-"));
  const db = new DatabaseSync(join(dataDir, "game.sqlite"));
  db.exec(
    "CREATE TABLE rooms(id INTEGER PRIMARY KEY,name TEXT NOT NULL,subtitle TEXT NOT NULL,duration INTEGER NOT NULL,min_bet INTEGER NOT NULL,max_bet INTEGER NOT NULL,stream_url TEXT DEFAULT '',status TEXT DEFAULT 'waiting',final INTEGER DEFAULT 0,round_number INTEGER DEFAULT 0,closes_at INTEGER,result TEXT,pool_kara INTEGER DEFAULT 0,pool_krus INTEGER DEFAULT 0); INSERT INTO rooms(id,name,subtitle,duration,min_bet,max_bet) VALUES(88,'Preserved room','Old database',30,100,10000)",
  );
  db.close();
  const server = await startTestServer(dataDir);
  try {
    const response = await (await fetch(server.url + "/api/rooms/88")).json();
    assert.equal(response.room.name, "Preserved room");
    assert.equal(response.room.visibility, "public");
  } finally {
    await server.stop();
  }
});
