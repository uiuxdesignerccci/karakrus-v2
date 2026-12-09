import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { startTestServer } from "../helpers/server.ts";
import { postgresDatabase } from "../helpers/postgres.ts";
import { Database } from "../../server/database/index.ts";
import { bettingOpen } from "../../shared/utils/betting.ts";

test("betting remains available while waiting and expires only when ready to toss", () => {
  assert.equal(
    bettingOpen({
      status: "waiting_players",
      closes_at: null,
      players_needed: 1,
    }),
    true,
  );
  assert.equal(
    bettingOpen({ status: "betting", closes_at: 100, players_needed: 1 }, 101),
    true,
  );
  assert.equal(
    bettingOpen({ status: "betting", closes_at: 100, players_needed: 0 }, 101),
    false,
  );
  assert.equal(
    bettingOpen({ status: "closed", closes_at: 100, players_needed: 2 }),
    false,
  );
});

for (const backend of ["sqlite", "postgres"]) {
  test(
    `${backend}: joined players gate tosses, preserve stakes, and resume the same round`,
    {
      skip: backend === "postgres" && !process.env.TEST_DATABASE_URL,
    },
    async (t) => {
      let server: Awaited<ReturnType<typeof startTestServer>>, db: Database;
      const close = async () => {
        await db?.close();
        await server?.stop();
      };
      const url =
        backend === "postgres" ? await postgresDatabase(t, close) : "";
      server = await startTestServer(undefined, url);
      db = new Database({ url, file: join(server.dataDir, "game.sqlite") });
      if (!url) t.after(close);
      async function call(
        path: string,
        cookie = "",
        body?: object,
        method = body ? "POST" : "GET",
        portal = cookie.startsWith("kk_admin_session=") ? "admin" : "player",
      ) {
        const response = await fetch(server.url + "/api" + path, {
          method,
          headers: {
            "Content-Type": "application/json",
            "X-KK-Portal": portal,
            cookie,
          },
          body: body ? JSON.stringify(body) : undefined,
        });
        const data = await response.json();
        assert.notEqual(
          response.status,
          500,
          JSON.stringify(data) + server.output(),
        );
        return {
          status: response.status,
          data,
          cookie: response.headers.get("set-cookie")?.split(";")[0] || "",
        };
      }
      const admin = (
        await call(
          "/login",
          "",
          { email: "admin@local.invalid", password: "MidnightAdmin123!" },
          "POST",
          "admin",
        )
      ).cookie;
      const player = (
        await call("/login", "", {
          email: "player@local.invalid",
          password: "MidnightPlayer123!",
        })
      ).cookie;
      const zero = (
        await call("/login", "", {
          email: "player_zero@local.invalid",
          password: "MidnightPlayer123!",
        })
      ).cookie;
      const details = {
        name: "Player requirement",
        subtitle: "",
        duration: 300,
        min_bet: 100,
        max_bet: 10000,
      };
      const create = async (extra: object = {}) => {
        const response = await call("/admin/rooms", admin, {
          ...details,
          ...extra,
        });
        assert.equal(response.status, 201);
        return response.data.id as number;
      };
      const room = async (id: number) =>
        (await call(`/rooms/${id}`, admin)).data.room;
      const presence = (
        id: number,
        cookie: string,
        client_id: string,
        leave = false,
      ) =>
        call(
          `/rooms/${id}/presence`,
          cookie,
          { client_id },
          leave ? "DELETE" : "POST",
        );
      const action = (id: number, action: string, extra: object = {}) =>
        call(`/admin/rooms/${id}/action`, admin, { action, ...extra });
      const expire = async (id: number) => {
        await db.run(
          "UPDATE rooms SET closes_at=? WHERE id=?",
          Date.now() - 1,
          id,
        );
        return room(id);
      };
      async function until(id: number, status: string) {
        for (let n = 0; n < 60; n++) {
          const value = await room(id);
          if (value.status === status) return value;
          await delay(50);
        }
        assert.fail(
          `Room ${id} did not reach ${status}: ${JSON.stringify(await room(id))}`,
        );
      }
      const defaults = await create();
      assert.equal((await room(defaults)).min_players, 2);
      for (const value of [0, -1, 1.1, 1001, "2", null]) {
        assert.equal(
          (
            await call("/admin/rooms", admin, {
              ...details,
              min_players: value,
            })
          ).status,
          400,
        );
        assert.equal(
          (
            await call(
              `/admin/rooms/${defaults}`,
              admin,
              { min_players: value },
              "PUT",
            )
          ).status,
          400,
        );
      }
      assert.equal(
        (
          await call(
            `/admin/rooms/${defaults}`,
            admin,
            { min_players: 4 },
            "PUT",
          )
        ).status,
        200,
      );
      assert.equal(
        (await call(`/admin/rooms/${defaults}`, admin, details, "PUT")).status,
        200,
      );
      assert.equal((await room(defaults)).min_players, 4);
      for (const game_mode of ["live", "algorithm"]) {
        const id = await create({ game_mode, min_players: 3 });
        const first = randomUUID(),
          duplicate = randomUUID(),
          second = randomUUID();
        assert.equal((await presence(id, "", first)).status, 401);
        assert.equal((await presence(id, admin, first)).status, 403);
        assert.equal((await presence(id, player, "invalid")).status, 400);
        assert.equal((await presence(id, player, first)).status, 200);
        await presence(id, player, duplicate);
        assert.equal((await room(id)).joined_players, 1);
        await presence(id, zero, second);
        assert.equal((await room(id)).joined_players, 2);
        assert.equal((await room(id)).players_needed, 1);
        await presence(id, player, duplicate, true);
        await presence(id, zero, first, true);
        assert.equal(
          (await room(id)).joined_players,
          2,
          "deleting another player's tab cannot remove them",
        );
        assert.equal((await action(id, "start")).status, 200);
        assert.equal(
          (
            await call(`/rooms/${id}/bets`, player, {
              side: "kara",
              amount: 100,
            })
          ).status,
          201,
        );
        const balance = (await call("/me", player)).data.user.balance;
        const waiting = await expire(id);
        assert.equal(waiting.status, "waiting_players");
        assert.equal(waiting.closes_at, null);
        assert.equal(waiting.coin_faces, null);
        assert.equal(waiting.toss_started_at, null);
        assert.equal(waiting.pool_kara, 100);
        assert.equal(waiting.round_number, 1);
        assert.equal(
          (
            await call(`/rooms/${id}/bets`, player, {
              side: "kara",
              amount: 100,
            })
          ).status,
          201,
        );
        assert.equal(
          (await call("/me", player)).data.user.balance,
          balance - 100,
        );
        assert.equal(
          (await room(id)).joined_players,
          2,
          "multiple bets and presence count each player once",
        );
        await presence(id, player, first, true);
        assert.equal(
          (await room(id)).joined_players,
          2,
          "a departed bettor still counts",
        );
        await presence(id, player, first);
        await db.run(
          "UPDATE room_presence SET expires=0 WHERE room_id=? AND user_id=(SELECT id FROM users WHERE username='player')",
          id,
        );
        assert.equal(
          (await room(id)).joined_players,
          2,
          "expired presence does not remove a bettor",
        );
        assert.equal((await room(id)).players_needed, 1);
        assert.equal(
          (await action(id, "settle", { result: "kara", round_number: 1 }))
            .status,
          400,
        );
        assert.equal((await action(id, "start")).status, 400);
        assert.equal(
          (
            await call(
              `/admin/rooms/${id}`,
              admin,
              { ...details, min_players: 2 },
              "PUT",
            )
          ).status,
          409,
        );
        const resumedAt = Date.now();
        assert.equal(
          (await call(`/admin/rooms/${id}`, admin, { min_players: 2 }, "PUT"))
            .status,
          200,
        );
        const resumed = await room(id);
        assert.equal(resumed.status, "betting");
        assert.ok(resumed.closes_at >= resumedAt + 300000);
        assert.equal(resumed.round_number, 1);
        assert.equal(resumed.pool_kara, 200);
        assert.equal(
          (await call(`/admin/rooms/${id}`, admin, { min_players: 1 }, "PUT"))
            .status,
          409,
        );
        await presence(id, zero, second, true);
        assert.equal((await expire(id)).status, "waiting_players");
        await presence(id, zero, second);
        await until(id, "betting");
        assert.equal((await expire(id)).status, "closed");
        await presence(id, zero, second, true);
        await presence(id, player, first, true);
        if (game_mode === "algorithm") {
          await db.run(
            "UPDATE rooms SET toss_reveals_at=? WHERE id=?",
            Date.now() - 1,
            id,
          );
          await until(id, "settled");
        } else
          assert.equal(
            (await action(id, "settle", { result: "kara", round_number: 1 }))
              .status,
            200,
          );
        assert.equal((await room(id)).history.length, 1);
        assert.equal(
          (await room(id)).joined_players,
          1,
          "the settled bettor remains counted until the next round",
        );
        assert.equal((await action(id, "start")).status, 200);
        assert.equal(
          (await room(id)).joined_players,
          0,
          "previous-round bets do not count",
        );
        assert.equal((await room(id)).players_needed, 2);
        assert.equal((await expire(id)).status, "waiting_players");
      }

      const auto = await create({ game_mode: "algorithm" });
      const first = randomUUID(),
        second = randomUUID();
      await presence(auto, player, first);
      await presence(auto, zero, second);
      await action(auto, "auto_start");
      await expire(auto);
      await db.run(
        "UPDATE rooms SET toss_reveals_at=? WHERE id=?",
        Date.now() - 1,
        auto,
      );
      await until(auto, "settled");
      await presence(auto, zero, second, true);
      await db.run(
        "UPDATE rooms SET next_round_at=? WHERE id=?",
        Date.now() - 1,
        auto,
      );
      await until(auto, "betting");
      assert.equal((await expire(auto)).status, "waiting_players");
      assert.equal(
        (await action(auto, "final", { round_number: 2 })).status,
        200,
      );
      assert.equal((await room(auto)).auto_toss, false);
      await presence(auto, zero, second);
      await until(auto, "betting");
      await expire(auto);
      await db.run(
        "UPDATE rooms SET toss_reveals_at=? WHERE id=?",
        Date.now() - 1,
        auto,
      );
      await until(auto, "settled");
      assert.equal((await room(auto)).next_round_at, null);

      const vip = await create({ visibility: "vip" });
      assert.equal((await presence(vip, player, randomUUID())).status, 403);
      const primary = (await db.get<{ id: number }>(
        "SELECT id FROM users WHERE username='player'",
      ))!.id;
      await db.run(
        "INSERT INTO room_invitations(room_id,user_id,status) VALUES(?,?,'accepted')",
        vip,
        primary,
      );
      await presence(vip, player, randomUUID());
      assert.equal((await room(vip)).joined_players, 1);
      await db.run(
        "UPDATE room_invitations SET status='revoked' WHERE room_id=?",
        vip,
      );
      assert.equal((await room(vip)).joined_players, 0);
      const locked = (await call("/rooms", zero)).data.rooms.find(
        (r: { id: number }) => r.id === vip,
      );
      assert.equal(locked.joined_players, undefined);

      const departedVip = await create({ visibility: "vip", min_players: 1 });
      await db.run(
        "INSERT INTO room_invitations(room_id,user_id,status) VALUES(?,?,'accepted')",
        departedVip,
        primary,
      );
      await action(departedVip, "start");
      assert.equal(
        (
          await call(`/rooms/${departedVip}/bets`, player, {
            side: "kara",
            amount: 100,
          })
        ).status,
        201,
      );
      await db.run(
        "UPDATE room_invitations SET status='revoked' WHERE room_id=?",
        departedVip,
      );
      assert.equal((await room(departedVip)).joined_players, 1);
      assert.equal(
        (await call(`/rooms/${departedVip}`, player)).status,
        403,
        "counting the bet does not restore VIP access",
      );
      await db.run("UPDATE room_presence SET expires=0 WHERE room_id=?", auto);
      assert.equal((await room(auto)).joined_players, 0);
      await presence(auto, player, first);
      await db.run("UPDATE sessions SET expires=0 WHERE user_id=?", primary);
      assert.equal((await room(auto)).joined_players, 0);
      assert.equal((await presence(auto, player, first)).status, 401);
      assert.equal(
        (await room(departedVip)).joined_players,
        1,
        "session expiry does not remove a bettor",
      );
      const signingIn = await call("/login", "", {
        email: "player@local.invalid",
        password: "MidnightPlayer123!",
      });
      assert.equal(signingIn.status, 200);
      assert.equal((await call("/logout", signingIn.cookie, {})).status, 200);
      assert.equal(
        (await room(departedVip)).joined_players,
        1,
        "logout does not remove a bettor",
      );
      assert.equal(
        (
          await call(
            `/admin/players/${primary}/status`,
            admin,
            { active: false },
            "PUT",
          )
        ).status,
        200,
      );
      assert.equal(
        (await room(departedVip)).joined_players,
        1,
        "blocking does not remove an accepted bet",
      );
      await presence(auto, zero, second);
      const dataDir = server.dataDir;
      await db.close();
      await server.stop(false);
      server = await startTestServer(dataDir, url);
      db = new Database({ url, file: join(dataDir, "game.sqlite") });
      assert.equal((await room(auto)).joined_players, 0);
      assert.equal((await room(defaults)).min_players, 4);
      assert.equal(
        (await room(departedVip)).joined_players,
        1,
        "bets keep counting after presence is cleared on restart",
      );
      assert.equal((await expire(departedVip)).status, "closed");
      assert.equal(
        (
          await action(departedVip, "settle", {
            result: "kara",
            round_number: 1,
          })
        ).status,
        200,
      );
      assert.equal((await room(departedVip)).joined_players, 1);
      assert.equal((await action(departedVip, "start")).status, 200);
      assert.equal((await room(departedVip)).joined_players, 0);
    },
  );
}
