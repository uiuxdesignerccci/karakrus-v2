import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { startTestServer } from "../helpers/server.ts";

test("reactions are persistent, per-user, idempotent, room-scoped and permission-checked", async () => {
  let server = await startTestServer();
  let db = new DatabaseSync(join(server.dataDir, "game.sqlite"));
  async function call(path: string, cookie = "", body?: object) {
    const response = await fetch(server.url + "/api" + path, {
      method: body ? "POST" : "GET",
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
  try {
    const adminLogin = await fetch(server.url + "/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-KK-Portal": "admin" },
      body: JSON.stringify({
        email: "admin@local.invalid",
        password: "MidnightAdmin123!",
      }),
    });
    const adminCookie = adminLogin.headers.get("set-cookie")!.split(";")[0]!;
    const player = (
      await call("/login", "", {
        email: "player@local.invalid",
        password: "MidnightPlayer123!",
      })
    ).cookie;
    assert.ok(player);
    assert.ok(adminCookie);
    const uid = Number(
      db.prepare("SELECT id FROM users WHERE username='player'").get()!.id,
    );
    await call("/rooms/1/messages", player, { text: "React here" });
    const messages = async (cookie = player) =>
      (await call("/rooms/1/messages", cookie)).data.messages;
    const id = (await messages())[0].id;
    const react = (
      emoji: unknown,
      cookie = player,
      room = 1,
      message_id = id,
    ) => call(`/rooms/${room}/reactions`, cookie, { message_id, emoji });
    assert.equal((await react("👍", "")).status, 401);
    for (const emoji of ["invalid", 1, {}, undefined])
      assert.equal((await react(emoji)).status, 400);
    assert.equal(
      (
        await call("/rooms/1/reactions", player, {
          message_id: "1",
          emoji: "👍",
        })
      ).status,
      400,
    );
    assert.equal((await react("👍", player, 2)).status, 404);
    assert.equal((await react("👍", player, 1, 99999)).status, 404);
    assert.equal((await react("👍")).status, 200);
    assert.equal((await react("👍")).status, 200);
    assert.deepEqual((await messages())[0].reactions, [
      { emoji: "👍", count: 1, reacted: true },
    ]);
    assert.deepEqual((await messages(adminCookie))[0].reactions, [
      { emoji: "👍", count: 1, reacted: false },
    ]);
    assert.equal((await react("👍", adminCookie)).status, 200);
    assert.deepEqual((await messages())[0].reactions, [
      { emoji: "👍", count: 2, reacted: true },
    ]);
    assert.equal((await react("❤️")).status, 200);
    let state = (await messages())[0].reactions;
    assert.equal(state.find((r) => r.emoji === "👍").count, 1);
    assert.equal(state.find((r) => r.emoji === "👍").reacted, false);
    assert.equal(state.find((r) => r.emoji === "❤️").reacted, true);
    assert.equal((await react(null)).status, 200);
    assert.deepEqual((await messages())[0].reactions, [
      { emoji: "👍", count: 1, reacted: false },
    ]);
    assert.equal((await react(null)).status, 200);
    await call("/admin/rooms/1/moderation", adminCookie, {
      action: "mute",
      user_id: uid,
    });
    assert.equal((await react("😂")).status, 403);
    await call("/admin/rooms/1/moderation", adminCookie, {
      action: "unmute",
      user_id: uid,
    });
    assert.equal((await react("🎉")).status, 200);
    const dataDir = server.dataDir;
    db.close();
    await server.stop(false);
    server = await startTestServer(dataDir);
    db = new DatabaseSync(join(dataDir, "game.sqlite"));
    state = (await messages())[0].reactions;
    assert.equal(state.find((r) => r.emoji === "🎉").reacted, true);
    assert.equal(state.find((r) => r.emoji === "👍").count, 1);
    // Reaction storage cascades when moderation removes a message.
    assert.equal(
      (
        await call("/admin/rooms/1/moderation", adminCookie, {
          action: "delete",
          message_id: id,
        })
      ).status,
      200,
    );
    assert.equal(
      Number(
        db
          .prepare(
            "SELECT COUNT(*) count FROM room_reactions WHERE message_id=?",
          )
          .get(id)!.count,
      ),
      0,
    );
    assert.equal((await react("🔥")).status, 404);
    await call("/rooms/1/messages", player, { text: "Will expire" });
    const retainedId = (await messages())[0].id;
    await react("😮", player, 1, retainedId);
    for (let i = 0; i < 100; i++)
      db.prepare(
        "INSERT INTO room_messages(room_id,user_id,text,created) VALUES(1,?,?,?)",
      ).run(uid, `new-${i}`, Date.now());
    await call("/rooms/1/messages", player, { text: "Prune old history" });
    assert.equal(
      Number(
        db
          .prepare(
            "SELECT COUNT(*) count FROM room_reactions WHERE message_id=?",
          )
          .get(retainedId)!.count,
      ),
      0,
    );
    // VIP authorization is identical for reactions and messages.
    const vip = (
      await call("/admin/rooms", adminCookie, {
        name: "Private reactions",
        subtitle: "",
        duration: 30,
        min_bet: 100,
        max_bet: 1000,
        visibility: "vip",
      })
    ).data.id;
    await call(`/rooms/${vip}/messages`, adminCookie, { text: "Private" });
    const privateId = (await call(`/rooms/${vip}/messages`, adminCookie)).data
      .messages[0].id;
    assert.equal((await react("👍", player, vip, privateId)).status, 403);
    await call(`/admin/rooms/${vip}/invitations`, adminCookie, {
      user_id: uid,
      action: "invite",
    });
    await call(`/invitations/${vip}`, player, { action: "accept" });
    assert.equal((await react("👍", player, vip, privateId)).status, 200);
    await call(`/admin/rooms/${vip}/invitations`, adminCookie, {
      user_id: uid,
      action: "revoke",
    });
    assert.equal((await react(null, player, vip, privateId)).status, 403);
    // Reaction throttling is independent of message-send limits.
    await call("/rooms/2/messages", player, { text: "Rate limit" });
    const rateId = (await call("/rooms/2/messages", player)).data.messages[0]
      .id;
    for (let i = 0; i < 30; i++)
      assert.equal(
        (await react(i % 2 ? "👍" : "🔥", player, 2, rateId)).status,
        200,
      );
    assert.equal((await react("👍", player, 2, rateId)).status, 429);
  } finally {
    db.close();
    await server.stop();
  }
});
