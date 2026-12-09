import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { startTestServer } from "../helpers/server.ts";
import { postgresDatabase } from "../helpers/postgres.ts";
import { Database } from "../../server/database/index.ts";
import { digest } from "../../server/utils/security.ts";

for (const backend of ["sqlite", "postgres"] as const) {
  test(
    `${backend}: player and staff session history preserves end reasons, location, privacy and access scope`,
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
        method = body ? "POST" : "GET",
        portal = cookie.startsWith("kk_admin_session") ? "admin" : "player",
      ) {
        const response = await fetch(server!.url + "/api" + path, {
          method,
          headers: {
            "Content-Type": "application/json",
            "X-KK-Portal": portal,
            cookie,
            "X-Forwarded-For": "8.8.8.8",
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
      const playerCredentials = {
        email: "player@local.invalid",
        password: "MidnightPlayer123!",
      };
      const rootLogin = await call(
        "/login",
        "",
        { email: "admin@local.invalid", password: "MidnightAdmin123!" },
        "POST",
        "admin",
      );
      const root = rootLogin.cookie;
      assert.equal(rootLogin.status, 200);
      let player = (await call("/login", "", playerCredentials)).cookie;
      const playerId = (await call("/me", player)).data.user.id;
      let history = (await call("/sessions/history", player)).data.history;
      assert.equal(history.length, 1);
      assert.equal(history[0].active, true);
      assert.equal(history[0].location, "Local network"); // Spoofed forwarding headers are ignored.
      assert.equal(history[0].role, "player");
      assert.equal(history[0].ended, null);
      const originalId = history[0].id;
      assert.equal(
        JSON.stringify(history).includes(digest(player.split("=")[1]!)),
        false,
      );
      assert.equal(
        JSON.stringify(history).includes(player.split("=")[1]!),
        false,
      );
      assert.equal((await call("/sessions/history")).status, 401);
      assert.equal((await call("/admin/sessions", player)).status, 403);
      if (backend === "sqlite") {
        await db.run(
          "CREATE TRIGGER reject_replacement_history BEFORE INSERT ON session_history WHEN NEW.end_reason='replaced' BEGIN SELECT RAISE(ABORT,'history unavailable'); END",
        );
        const failed = await fetch(server!.url + "/api/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...playerCredentials,
            replaceSessionId: originalId,
          }),
        });
        assert.equal(failed.status, 500);
        assert.equal((await call("/me", player)).data.user.id, playerId);
        assert.equal(
          (await call("/sessions/history", player)).data.history[0].active,
          true,
        );
        await db.run("DROP TRIGGER reject_replacement_history");
      }
      await call("/logout", player, {}, "POST");
      assert.equal((await call("/sessions/history", player)).status, 401);
      player = (await call("/login", "", playerCredentials)).cookie;
      history = (await call("/sessions/history", player)).data.history;
      assert.equal(history.length, 2);
      assert.equal(history[1].id, originalId);
      assert.equal(history[1].end_reason, "logout");
      assert.ok(history[1].ended);
      assert.equal(history[1].active, false);
      const conflict = await call("/login", "", playerCredentials);
      const replace = await call("/login", "", {
        ...playerCredentials,
        replaceSessionId: conflict.data.sessionConflict.id,
      });
      assert.equal(replace.status, 200);
      player = replace.cookie;
      history = (await call("/sessions/history", player)).data.history;
      assert.equal(history[1].end_reason, "replaced");
      assert.equal(history.filter((entry: any) => entry.active).length, 1);
      const changed = await call("/password", player, {
        currentPassword: playerCredentials.password,
        password: "Orbit23!Delta",
      });
      assert.equal(changed.status, 200);
      player = changed.cookie;
      history = (await call("/sessions/history", player)).data.history;
      assert.equal(history[1].end_reason, "password_changed");
      await db.run(
        "UPDATE session_history SET location='Makati, Metro Manila, Philippines' WHERE session_id=?",
        history[0].id,
      );
      const publicLocation = (await call("/sessions/history", player)).data
        .history[0];
      assert.equal(
        publicLocation.location,
        "Makati, Metro Manila, Philippines",
      );
      assert.equal("ip_address" in publicLocation, false);
      const all = await call("/admin/sessions", root);
      assert.equal(all.status, 200);
      assert.ok(all.data.history.some((entry: any) => entry.role === "admin"));
      assert.ok(all.data.history.some((entry: any) => entry.role === "player"));
      assert.ok(
        (await call("/admin/sessions?role=player", root)).data.history.every(
          (entry: any) => entry.role === "player",
        ),
      );
      assert.ok(
        (await call("/admin/sessions?role=admin", root)).data.history.every(
          (entry: any) => entry.role === "admin",
        ),
      );
      assert.equal(
        (await call("/admin/sessions?role=other", root)).status,
        400,
      );
      assert.equal(
        (await call("/admin/sessions?search=missing-account", root)).data
          .history.length,
        0,
      );
      assert.ok(
        (await call("/sessions/history?user_id=1", player)).data.history.every(
          (entry: any) => entry.user_id === playerId,
        ),
      );
      const role = (await call("/admin/roles", root)).data.roles.find(
        (role: any) => role.name === "Operator",
      );
      const created = await call("/admin/staff", root, {
        firstName: "Nina",
        lastName: "Reyes",
        email: "history@example.com",
        password: "Orbit23!Delta",
        roleId: role.id,
        roomIds: [1],
      });
      assert.equal(created.status, 201);
      const staffId = created.data.user.id;
      const login = async (password = "Orbit23!Delta") =>
        call(
          "/login",
          "",
          { email: "history@example.com", password },
          "POST",
          "admin",
        );
      let staff = (await login()).cookie;
      assert.equal((await call("/admin/sessions", staff)).status, 403);
      assert.equal(
        (
          await call(
            `/admin/staff/${rootLogin.data.user.id}/sessions/history`,
            staff,
          )
        ).status,
        403,
      );
      const staffSession = (await call("/sessions", staff)).data.sessions[0];
      await call(
        `/admin/staff/${staffId}/sessions/${staffSession.id}`,
        root,
        undefined,
        "DELETE",
      );
      history = (await call(`/admin/staff/${staffId}/sessions/history`, root))
        .data.history;
      assert.equal(history[0].end_reason, "revoked");
      assert.equal(history[0].active, false);
      staff = (await login()).cookie;
      assert.equal(
        (
          await call(
            `/admin/staff/${staffId}/password`,
            root,
            { password: "Orbit45!Delta" },
            "PUT",
          )
        ).status,
        200,
      );
      history = (await call(`/admin/staff/${staffId}/sessions/history`, root))
        .data.history;
      assert.equal(history[0].end_reason, "password_reset");
      staff = (await login("Orbit45!Delta")).cookie;
      assert.equal(
        (
          await call(
            `/admin/staff/${staffId}/status`,
            root,
            { active: false },
            "PUT",
          )
        ).status,
        200,
      );
      history = (await call(`/admin/staff/${staffId}/sessions/history`, root))
        .data.history;
      assert.equal(history[0].end_reason, "deactivated");
      assert.equal((await call("/me", staff)).data.user, null);
      const current = (await call("/sessions", player)).data.sessions[0];
      await db.run(
        "UPDATE sessions SET expires=? WHERE id=?",
        Date.now() - 1,
        current.id,
      );
      // The worker archives expiry; a fresh sign-in also handles it atomically if it wins the race.
      player = (
        await call("/login", "", {
          email: "player@local.invalid",
          password: "Orbit23!Delta",
        })
      ).cookie;
      history = (await call("/sessions/history", player)).data.history;
      assert.equal(
        history.find((entry: any) => entry.id === current.id).end_reason,
        "expired",
      );
      assert.equal(history.filter((entry: any) => entry.active).length, 1);
      for (let i = 0; i < 35; i++)
        await db.run(
          "INSERT INTO session_history(session_id,user_id,expires,ended,end_reason) VALUES(?,?,?,?,'logout')",
          randomUUID(),
          playerId,
          2000,
          1000,
        );
      const page = await call("/sessions/history", player);
      assert.equal(page.data.history.length, 30);
      assert.ok(page.data.nextCursor);
      const next = await call(
        `/sessions/history?before=${page.data.nextCursor}`,
        player,
      );
      assert.ok(
        next.data.history.every(
          (entry: any) => entry.history_id < page.data.nextCursor,
        ),
      );
      assert.equal(
        (await call("/sessions/history?before=NaN", player)).status,
        400,
      );
      // Restart does not lose ended sessions or their original locations.
      const total = (await db.get<{ n: number }>(
        "SELECT COUNT(*) n FROM session_history",
      ))!.n;
      const dataDir = server.dataDir;
      await db.close();
      await server.stop(false);
      server = await startTestServer(dataDir, url);
      db = new Database({ url, file: join(dataDir, "game.sqlite") });
      assert.equal(
        (await db.get<{ n: number }>("SELECT COUNT(*) n FROM session_history"))!
          .n,
        total,
      );
      assert.equal((await call("/sessions/history", player)).status, 200);
    },
  );
}
