import { seedJoinedPlayers } from "../helpers/presence.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { startTestServer } from "../helpers/server.ts";
import { postgresDatabase } from "../helpers/postgres.ts";
import { Database } from "../../server/database/index.ts";

test(
  "PostgreSQL API: accounts, persistent room settings, VIP/chat, concurrent bets and settlement",
  { skip: !process.env.TEST_DATABASE_URL },
  async (t) => {
    let server: Awaited<ReturnType<typeof startTestServer>> | undefined;
    let db: Database | undefined;
    const url = await postgresDatabase(t, async () => {
      await server?.stop();
      await db?.close();
    });
    server = await startTestServer(undefined, url);
    db = new Database({ url });
    async function call(
      path: string,
      body?: unknown,
      cookie?: string,
      method = body ? "POST" : "GET",
    ) {
      const actionBody = body as
        { action?: string; round_number?: number } | undefined;
      if (
        actionBody?.action === "settle" &&
        actionBody.round_number === undefined
      ) {
        const roomId = path.match(/rooms\/(\d+)/)?.[1];
        const current = await call(`/rooms/${roomId}`, undefined, cookie);
        body = { ...actionBody, round_number: current.data.room.round_number };
      }
      const response = await fetch(server!.url + "/api" + path, {
        method,
        headers: {
          "Content-Type": "application/json",
          "X-KK-Portal":
            cookie?.startsWith("kk_admin_session=") ||
            (body as { email?: string })?.email === "admin@local.invalid"
              ? "admin"
              : "player",
          ...(cookie ? { cookie } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await response.json();
      assert.notEqual(
        response.status,
        500,
        `${path}: ${JSON.stringify(data)}\n${server!.output()}`,
      );
      return {
        status: response.status,
        data,
        cookie: response.headers.get("set-cookie")?.split(";")[0],
      };
    }
    const admin = (
      await call("/login", {
        email: "admin@local.invalid",
        password: "MidnightAdmin123!",
      })
    ).cookie!;
    const player = (
      await call("/login", {
        email: "PLAYER@LOCAL.INVALID",
        password: "MidnightPlayer123!",
      })
    ).cookie!;
    assert.ok(
      admin,
      JSON.stringify(
        await call("/login", {
          email: "admin@local.invalid",
          password: "MidnightAdmin123!",
        }),
      ) + server.output(),
    );
    assert.ok(player);
    assert.equal(
      (
        await call("/register", {
          password: "Orbit23!Delta",
          firstName: "First",
          lastName: "Last",
          birthdate: "1990-01-01",
          email: "new@example.com",
        })
      ).status,
      201,
    );
    const code = /code (\d{6})/.exec(server.output())?.[1];
    assert.ok(code);
    const verifications = await Promise.all(
      [1, 2].map(() => call("/verify", { email: "new@example.com", code })),
    );
    assert.deepEqual(
      verifications.map((result) => result.status).sort(),
      [200, 400],
    );
    const second = verifications.find(
      (result) => result.status === 200,
    )!.cookie!;
    const secondId = (await call("/me", undefined, second)).data.user.id;
    const playerId = (await call("/me", undefined, player)).data.user.id;
    assert.equal(
      (await call("/rooms/not-a-number", undefined, player)).status,
      404,
    );
    assert.equal(
      (await call("/rooms/9007199254740993", undefined, player)).status,
      404,
    );
    const settings = {
      name: "Saved VIP",
      subtitle: "Persistent settings",
      duration: 30,
      min_bet: 100,
      max_bet: 100000,
      visibility: "vip",
    };
    const created = await call("/admin/rooms", settings, admin);
    assert.equal(created.status, 201);
    const id = created.data.id;
    assert.equal(typeof id, "number");
    assert.equal(
      (
        await call(
          `/admin/rooms/${id}`,
          { ...settings, name: "Updated VIP" },
          admin,
          "PUT",
        )
      ).status,
      200,
    );
    const stream = {
      stream_provider: "srs",
      srs_whep_url: "https://example.com/coin/whep",
    };
    assert.equal(
      (await call(`/admin/rooms/${id}/stream`, stream, admin, "PUT")).status,
      200,
    );
    const staff = {
      staff_stream_provider: "srs",
      staff_srs_whep_url: "https://example.com/staff/whep",
    };
    assert.equal(
      (await call(`/admin/rooms/${id}/staff-stream`, staff, admin, "PUT"))
        .status,
      200,
    );
    assert.equal(
      (
        await call(
          "/admin/settings",
          { announcement: "Persist this" },
          admin,
          "PUT",
        )
      ).status,
      200,
    );
    assert.equal((await call(`/rooms/${id}`, undefined, player)).status, 403);
    for (const [user_id, cookie] of [
      [playerId, player],
      [secondId, second],
    ] as const) {
      assert.equal(
        (
          await call(
            `/admin/rooms/${id}/invitations`,
            { user_id, action: "invite" },
            admin,
          )
        ).status,
        200,
      );
      assert.equal(
        (await call(`/invitations/${id}`, { action: "accept" }, cookie)).status,
        200,
      );
    }
    assert.deepEqual(
      (await call("/admin/players?search=pla", undefined, admin)).data.players
        .map((item: { email: string }) => item.email)
        .sort(),
      ["player@local.invalid", "player_zero@local.invalid"],
    );
    assert.equal(
      (await call("/admin/players?search=%", undefined, admin)).data.players
        .length,
      0,
    );
    assert.equal(
      (await call(`/rooms/${id}/messages`, { text: "Saved chat" }, player))
        .status,
      201,
    );
    const message = (await call(`/rooms/${id}/messages`, undefined, second))
      .data.messages[0];
    assert.equal(
      (
        await call(
          `/rooms/${id}/reactions`,
          { message_id: message.id, emoji: "👍" },
          second,
        )
      ).status,
      200,
    );
    const chat = (await call(`/rooms/${id}/messages`, undefined, second)).data
      .messages[0];
    assert.deepEqual(chat.reactions, [
      { emoji: "👍", count: 1, reacted: true },
    ]);
    assert.equal(
      (await call(`/admin/rooms/${id}/action`, { action: "start" }, admin))
        .status,
      200,
    );
    const bets = await Promise.all(
      [1, 2].map(() =>
        call(`/rooms/${id}/bets`, { side: "kara", amount: 70000 }, player),
      ),
    );
    assert.deepEqual(bets.map((result) => result.status).sort(), [201, 400]);
    assert.equal(
      (await call(`/rooms/${id}/bets`, { side: "krus", amount: 10000 }, second))
        .status,
      201,
    );
    assert.equal(
      (await call("/me", undefined, player)).data.user.balance,
      30000,
    );
    await seedJoinedPlayers(db, id);
    await db.run(
      "UPDATE rooms SET closes_at=? WHERE id=?",
      Date.now() - 100,
      id,
    );
    const settlements = await Promise.all(
      [1, 2].map(() =>
        call(
          `/admin/rooms/${id}/action`,
          { action: "settle", result: "kara" },
          admin,
        ),
      ),
    );
    assert.deepEqual(
      settlements.map((result) => result.status).sort(),
      [200, 400],
    );
    assert.equal(
      (await call("/me", undefined, player)).data.user.balance,
      106000,
    );
    assert.equal(
      (await call("/me", undefined, second)).data.user.balance,
      90000,
    );
    assert.equal(
      (await db.get<{ n: number }>(
        "SELECT COUNT(*) n FROM rounds WHERE room_id=?",
        id,
      ))!.n,
      1,
    );
    assert.equal(
      (await call("/admin/dashboard", undefined, admin)).data.fees,
      4000,
    );
    assert.equal(
      (
        await call(
          `/admin/rooms/${id}/moderation`,
          { action: "mute", user_id: secondId },
          admin,
        )
      ).status,
      200,
    );
    assert.equal(
      (await call(`/rooms/${id}/messages`, { text: "Blocked" }, second)).status,
      403,
    );
    const before = (await call(`/rooms/${id}`, undefined, player)).data;
    const dir = server.dataDir;
    await server.stop(false);
    server = await startTestServer(dir, url);
    const after = (await call(`/rooms/${id}`, undefined, player)).data;
    assert.deepEqual(after, before);
    assert.equal(after.room.name, "Updated VIP");
    assert.equal(after.room.staff_srs_whep_url, staff.staff_srs_whep_url);
    assert.equal(after.room.srs_whep_url, stream.srs_whep_url);
    assert.equal(
      (await call("/admin/settings", undefined, admin)).data.announcement,
      "Persist this",
    );
    assert.equal(
      (await call(`/rooms/${id}/messages`, undefined, second)).data.muted,
      true,
    );
    assert.ok(
      (await call("/rooms")).data.rooms.some(
        (room: { id: number; locked?: boolean }) =>
          room.id === id && room.locked,
      ),
    );
  },
);
