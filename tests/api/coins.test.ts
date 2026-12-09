import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { startTestServer } from "../helpers/server.ts";
import { postgresDatabase } from "../helpers/postgres.ts";
import { Database } from "../../server/database/index.ts";
import { coinUnits } from "../../shared/utils/coins.ts";

test("coin inputs preserve hundredths and reject invalid precision or unsafe amounts", () => {
  for (const [input, expected] of [
    ["0", 0],
    ["1000", 100000],
    ["1.01", 101],
    ["0.29", 29],
    ["90071992547409.91", Number.MAX_SAFE_INTEGER],
  ] as const)
    assert.equal(coinUnits(input), expected);
  for (const input of [
    "",
    "-1",
    "1.001",
    "NaN",
    "Infinity",
    "1e3",
    "90071992547409.92",
    " 1 ",
  ])
    assert.equal(coinUnits(input), null, input);
});

for (const backend of ["sqlite", "postgres"]) {
  test(
    `${backend}: starting coins, grants, permissions, concurrent bets and restart`,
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
        portal = "admin",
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
      const root = await call("/login", "", {
        email: "admin@local.invalid",
        password: "MidnightAdmin123!",
      });
      const empty = (await db.get<{
        id: number;
        balance: number;
        verified: number;
      }>(
        "SELECT id,balance,verified FROM users WHERE username='player_zero'",
      ))!;
      assert.equal(empty.balance, 0);
      assert.equal(empty.verified, 1);
      const target = `/admin/players/${empty.id}/coins`;
      const player = await call(
        "/login",
        "",
        { email: "player_zero@local.invalid", password: "MidnightPlayer123!" },
        "POST",
        "player",
      );
      assert.equal(player.status, 200);
      const original = (await db.get<{ balance: number }>(
        "SELECT balance FROM users WHERE username='player'",
      ))!.balance;
      const settings = () => call("/admin/settings", root.cookie);
      const save = (body: object) =>
        call("/admin/settings", root.cookie, body, "PUT");
      assert.equal((await settings()).data.startingBalance, 100000);
      for (const startingBalance of [
        -1,
        0.1,
        "100",
        null,
        Number.MAX_SAFE_INTEGER + 1,
      ])
        assert.equal((await save({ startingBalance })).status, 400);
      assert.equal((await save({})).status, 400);
      assert.equal(
        (await save({ announcement: "Before", startingBalance: 12345 })).status,
        200,
      );
      async function register(username: string) {
        assert.equal(
          (
            await call(
              "/register",
              "",
              {
                password: "Orbit23!Delta",
                firstName: "Mia",
                lastName: "Cruz",
                birthdate: "1990-01-01",
                email: `${username}@example.com`,
              },
              "POST",
              "player",
            )
          ).status,
          201,
        );
        return (await db.get<{ balance: number }>(
          "SELECT balance FROM users WHERE email=?",
          `${username}@example.com`,
        ))!.balance;
      }
      assert.equal(await register("coin_new_one"), 12345);
      assert.equal((await save({ announcement: "After" })).status, 200);
      assert.equal((await settings()).data.startingBalance, 12345);
      assert.equal((await save({ startingBalance: 0 })).status, 200);
      assert.equal((await settings()).data.announcement, "After");
      assert.equal(await register("coin_new_zero"), 0);
      assert.equal(
        (await db.get<{ balance: number }>(
          "SELECT balance FROM users WHERE username='player'",
        ))!.balance,
        original,
      );
      assert.equal(
        (await db.get<{ balance: number }>(
          "SELECT balance FROM users WHERE email='coin_new_one@example.com'",
        ))!.balance,
        12345,
      );

      async function staff(name: string, permissions: string[]) {
        const role = await call("/admin/roles", root.cookie, {
          name,
          permissions,
        });
        assert.equal(role.status, 201);
        assert.equal(
          (
            await call("/admin/staff", root.cookie, {
              firstName: "Nina",
              lastName: "Reyes",
              email: `${name}@example.com`,
              password: "Orbit23!Delta",
              roleId: role.data.id,
              roomIds: [],
            })
          ).status,
          201,
        );
        return (
          await call("/login", "", {
            email: `${name}@example.com`,
            password: "Orbit23!Delta",
          })
        ).cookie;
      }
      const viewer = await staff("coin-viewer", [
        "players.view",
        "settings.view",
      ]);
      const giver = await staff("coin-giver", [
        "players.view",
        "players.give_coins",
      ]);
      const actionOnly = await staff("coin-action", ["players.give_coins"]);
      assert.equal((await call(target, "", { amount: 100 })).status, 401);
      assert.equal(
        (await call(target, player.cookie, { amount: 100 }, "POST", "player"))
          .status,
        403,
      );
      for (const cookie of [viewer, actionOnly])
        assert.equal((await call(target, cookie, { amount: 100 })).status, 403);
      assert.equal(
        (await call("/admin/settings", viewer, { startingBalance: 0 }, "PUT"))
          .status,
        403,
      );
      for (const amount of [
        0,
        -1,
        0.5,
        "100",
        null,
        Number.MAX_SAFE_INTEGER + 1,
      ])
        assert.equal((await call(target, root.cookie, { amount })).status, 400);
      for (const id of ["bad", "999999", String(root.data.user.id)])
        assert.equal(
          (
            await call(`/admin/players/${id}/coins`, root.cookie, {
              amount: 100,
            })
          ).status,
          404,
        );
      assert.deepEqual((await call(target, giver, { amount: 1234 })).data, {
        balance: 1234,
      });
      assert.deepEqual((await call(target, root.cookie, { amount: 1 })).data, {
        balance: 1235,
      });
      const grants = await db.all<{ action: string; admin_id: number }>(
        "SELECT action,admin_id FROM audit WHERE target=? AND outcome='success' AND action LIKE 'Gave %'",
        `Player #${empty.id}`,
      );
      assert.equal(grants.length, 2);
      assert.ok(
        grants.some(
          (g) =>
            g.action === "Gave 0.01 coins; balance 12.35 coins" &&
            g.admin_id === root.data.user.id,
        ),
      );
      assert.ok(
        (
          await call(`/admin/players/${empty.id}/activities`, root.cookie)
        ).data.activities.some((a: { action: string }) =>
          a.action.startsWith("Gave "),
        ),
      );
      assert.equal(
        (await call(target, root.cookie, { amount: Number.MAX_SAFE_INTEGER }))
          .status,
        400,
      );

      const room = await call("/admin/rooms", root.cookie, {
        name: "Coin race",
        subtitle: "",
        duration: 300,
        min_bet: 100,
        max_bet: 10000,
      });
      assert.equal(room.status, 201);
      const roomId = room.data.id;
      await call(`/admin/rooms/${roomId}/action`, root.cookie, {
        action: "start",
      });
      const [grant, bet] = await Promise.all([
        call(target, giver, { amount: 200 }),
        call(
          `/rooms/${roomId}/bets`,
          player.cookie,
          { side: "kara", amount: 100 },
          "POST",
          "player",
        ),
      ]);
      assert.equal(grant.status, 200);
      assert.equal(bet.status, 201);
      await Promise.all([
        call(target, giver, { amount: 1 }),
        call(target, root.cookie, { amount: 1 }),
      ]);
      assert.equal(
        (await call("/me", player.cookie, undefined, "GET", "player")).data.user
          .balance,
        1337,
      );
      assert.equal(
        (
          await call(
            `/rooms/${roomId}/bets`,
            player.cookie,
            { side: "kara", amount: 2000 },
            "POST",
            "player",
          )
        ).data.error,
        "Not enough coins",
      );
      assert.equal(
        (
          await call(
            `/admin/players/${empty.id}/status`,
            root.cookie,
            { active: false },
            "PUT",
          )
        ).status,
        200,
      );
      assert.equal(
        (await call(target, root.cookie, { amount: 100 })).status,
        200,
      );
      assert.equal(
        (
          await call(
            `/admin/players/${empty.id}/status`,
            root.cookie,
            { active: true },
            "PUT",
          )
        ).status,
        200,
      );
      assert.equal((await save({ startingBalance: 321 })).status, 200);

      const dataDir = server.dataDir;
      await db.close();
      await server.stop(false);
      server = await startTestServer(dataDir, url);
      db = new Database({ url, file: join(dataDir, "game.sqlite") });
      assert.equal((await settings()).data.startingBalance, 321);
      assert.equal(
        (await db.get<{ balance: number }>(
          "SELECT balance FROM users WHERE id=?",
          empty.id,
        ))!.balance,
        1437,
      );
      assert.equal(
        (await db.get<{ n: number }>(
          "SELECT COUNT(*) n FROM users WHERE username='player_zero'",
        ))!.n,
        1,
      );
    },
  );
}
