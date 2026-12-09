import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { startTestServer } from "../helpers/server.ts";
import { postgresDatabase } from "../helpers/postgres.ts";
import { Database } from "../../server/database/index.ts";

for (const backend of ["sqlite", "postgres"] as const) {
  test(
    `${backend}: admin session filters combine account, Manila date, active status and pagination`,
    { skip: backend === "postgres" && !process.env.TEST_DATABASE_URL },
    async (t) => {
      let server: Awaited<ReturnType<typeof startTestServer>> | undefined;
      let db: Database | undefined;
      const close = async () => {
        await server?.stop();
        await db?.close();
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
        portal = cookie.startsWith("kk_session=") ? "player" : "admin",
      ) {
        const response = await fetch(server!.url + "/api" + path, {
          method: body ? "POST" : "GET",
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
          `${path}: ${JSON.stringify(data)} ${server!.output()}`,
        );
        return {
          status: response.status,
          data,
          cookie: response.headers.get("set-cookie")?.split(";")[0] || "",
        };
      }
      const rootLogin = await call("/login", "", {
        email: "admin@local.invalid",
        password: "MidnightAdmin123!",
      });
      const root = rootLogin.cookie,
        rootId = rootLogin.data.user.id;
      const playerLogin = await call(
        "/login",
        "",
        { email: "player@local.invalid", password: "MidnightPlayer123!" },
        "player",
      );
      const player = playerLogin.cookie,
        playerId = playerLogin.data.user.id;
      const roleId = (await call("/admin/roles", root)).data.roles.find(
        (role: any) => role.name === "Operator",
      ).id;
      const created = await call("/admin/staff", root, {
        firstName: "Nina",
        lastName: "Reyes",
        email: "filters@example.com",
        password: "Orbit23!Delta",
        roleId,
        roomIds: [],
      });
      assert.equal(created.status, 201);
      const staffId = created.data.user.id;
      const staff = (
        await call("/login", "", {
          email: "filters@example.com",
          password: "Orbit23!Delta",
        })
      ).cookie;
      const date = "2025-06-15",
        start = Date.parse(`${date}T00:00:00+08:00`);
      await db.run("UPDATE sessions SET created=?", start + 3000);
      await db.run("UPDATE session_history SET created=?", start + 3000);
      async function past(
        userId: number,
        created: number | null,
        ended: number | null = start + 5000,
      ) {
        const id = randomUUID();
        await db!.run(
          "INSERT INTO session_history(session_id,user_id,created,expires,ended,end_reason) VALUES(?,?,?,?,?,?)",
          id,
          userId,
          created,
          Date.now() + 86400000,
          ended,
          ended === null ? null : "logout",
        );
        return id;
      }
      const previous = await past(playerId, start - 1);
      const midnight = await past(playerId, start);
      const last = await past(playerId, start + 86400000 - 1);
      const nextDay = await past(playerId, start + 86400000);
      await past(staffId, start + 1000);
      await past(rootId, null);
      const orphan = await past(playerId, start + 2000, null);
      const list = async (query = "") =>
        (await call("/admin/sessions" + (query ? "?" + query : ""), root)).data;
      const players = await list(`player_id=${playerId}&signed_in=${date}`);
      assert.equal(players.history.length, 4);
      assert.ok(
        players.history.every(
          (entry: any) => entry.user_id === playerId && entry.role === "player",
        ),
      );
      assert.ok(players.history.some((entry: any) => entry.id === midnight));
      assert.ok(players.history.some((entry: any) => entry.id === last));
      assert.equal(
        players.history.some((entry: any) =>
          [previous, nextDay].includes(entry.id),
        ),
        false,
      );
      assert.equal(
        players.history.find((entry: any) => entry.id === orphan).active,
        false,
      );
      const admins = await list(`staff_id=${staffId}&signed_in=${date}`);
      assert.equal(admins.history.length, 2);
      assert.ok(
        admins.history.every(
          (entry: any) => entry.user_id === staffId && entry.role === "admin",
        ),
      );
      const active = await list("active=true");
      assert.equal(active.history.length, 3);
      assert.ok(active.history.every((entry: any) => entry.active));
      const combined = await list(
        `role=player&player_id=${playerId}&signed_in=${date}&active=true&search=PLAYER`,
      );
      assert.equal(combined.history.length, 1);
      assert.equal(combined.history[0].user_id, playerId);
      assert.ok(
        (await list("active=false")).history.some(
          (entry: any) => !entry.active,
        ),
      );
      assert.equal(
        (await list("signed_in=2025-06-16&active=true")).history.length,
        0,
      );
      for (const query of [
        "player_id=invalid",
        "staff_id=-1",
        "player_id=9007199254740992",
        `player_id=${playerId}&staff_id=${staffId}`,
        `role=admin&player_id=${playerId}`,
        "signed_in=2025-02-29",
        "signed_in=2025-04-31",
        "signed_in=06-15-2025",
        "signed_in=2025-06-15&signed_in=2025-06-16",
        "active=1",
        "active=true&active=false",
      ])
        assert.equal(
          (await call(`/admin/sessions?${query}`, root)).status,
          400,
          query,
        );
      const options = await call("/admin/sessions/accounts?role=player", root);
      assert.equal(options.status, 200);
      assert.ok(
        options.data.accounts.some(
          (account: any) =>
            account.id === playerId && account.label.includes("player"),
        ),
      );
      assert.equal(
        options.data.accounts.some((account: any) => account.id === staffId),
        false,
      );
      const staffOptions = await call(
        "/admin/sessions/accounts?role=admin&search=FILTERS%40EXAMPLE.COM",
        root,
      );
      assert.deepEqual(staffOptions.data.accounts, [
        { id: staffId, label: "Nina Reyes · filters@example.com" },
      ]);
      assert.equal("password" in staffOptions.data.accounts[0], false);
      assert.equal(
        (await call("/admin/sessions/accounts?role=other", root)).status,
        400,
      );
      assert.equal(
        (
          await call(
            "/admin/sessions/accounts?role=player&search=" + "x".repeat(101),
            root,
          )
        ).status,
        400,
      );
      assert.equal(
        (await call("/admin/sessions/accounts?role=player", staff)).status,
        403,
      );
      assert.equal(
        (await call("/admin/sessions/accounts?role=player", player)).status,
        403,
      );
      assert.equal(
        (await call("/admin/sessions/accounts?role=player")).status,
        401,
      );
      assert.ok(
        (
          await call(`/sessions/history?staff_id=${rootId}&active=true`, player)
        ).data.history.every((entry: any) => entry.user_id === playerId),
      );
      for (let i = 0; i < 35; i++) await past(playerId, start + 1000);
      const query = `role=player&player_id=${playerId}&signed_in=${date}&search=player`;
      const first = await list(query);
      assert.equal(first.history.length, 30);
      assert.ok(first.nextCursor);
      const second = await list(query + `&before=${first.nextCursor}`);
      assert.equal(second.history.length, 9);
      assert.ok(
        second.history.every(
          (entry: any) =>
            entry.user_id === playerId &&
            entry.created >= start &&
            entry.created < start + 86400000,
        ),
      );
      assert.equal(
        new Set(
          [...first.history, ...second.history].map(
            (entry: any) => entry.history_id,
          ),
        ).size,
        39,
      );
    },
  );
}
