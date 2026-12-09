import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { startTestServer } from "../helpers/server.ts";
import { postgresDatabase } from "../helpers/postgres.ts";
import { Database } from "../../server/database/index.ts";
import { digest, hash } from "../../server/utils/security.ts";
import { staffHome, staffPageAllowed } from "../../shared/utils/permissions.ts";
import type { PlayerActivity } from "../../shared/types/game.ts";
import { setTimeout as delay } from "node:timers/promises";

for (const backend of ["sqlite", "postgres"] as const) {
  test(
    `${backend}: player directory, delegated access, blocking, sessions and activities`,
    {
      skip: backend === "postgres" && !process.env.TEST_DATABASE_URL,
    },
    async (t) => {
      let server: Awaited<ReturnType<typeof startTestServer>>, db: Database;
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
          `${path}: ${JSON.stringify(data)} ${server.output()}`,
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
      const primary = await db.get<{ id: number }>(
        "SELECT id FROM users WHERE username='player'",
      );
      const id = primary!.id,
        path = `/admin/players/${id}`;
      const playerLogin = () =>
        call(
          "/login",
          "",
          { email: "player@local.invalid", password: "MidnightPlayer123!" },
          "POST",
          "player",
        );
      let player = await playerLogin();
      assert.equal(player.status, 200);
      const pass = hash("Orbit23!Delta");
      for (let n = 0; n < 28; n++)
        await db.run(
          "INSERT INTO users(username,password,first_name,last_name,birthdate,email,verified,active) VALUES(?,?,?,?,?,?,?,?)",
          `filter_${n}`,
          pass,
          "Filter",
          `Player ${n}`,
          "1995-01-01",
          `filter${n}@example.com`,
          n % 2,
          n < 26 ? 1 : 0,
        );
      const expiredId = (await db.get<{ id: number }>(
        "SELECT id FROM users WHERE username='filter_1'",
      ))!.id;
      await db.run(
        "INSERT INTO sessions(token,user_id,expires,id) VALUES('expired-token',?,?,'expired-fixture')",
        expiredId,
        Date.now() - 1000,
      );
      const directory = await call("/admin/players/directory", root.cookie);
      assert.equal(directory.status, 200);
      assert.equal(directory.data.total, 28);
      assert.equal(directory.data.players.length, 25);
      assert.deepEqual(directory.data.metrics, {
        total: 30,
        active: 28,
        blocked: 2,
        signedIn: 1,
      });
      assert.equal(
        (await call("/admin/players/directory?page=2", root.cookie)).data
          .players.length,
        3,
      );
      assert.equal(
        (await call("/admin/players/directory?page=999", root.cookie)).data
          .page,
        2,
      );
      const filtered = await call(
        "/admin/players/directory?status=blocked&verified=false&signed_in=false&search=filter26@example.com",
        root.cookie,
      );
      assert.equal(filtered.data.total, 1);
      assert.deepEqual(filtered.data.metrics, directory.data.metrics);
      assert.equal(
        (await call("/admin/players/directory?search=%25", root.cookie)).data
          .total,
        0,
      );
      assert.equal(
        (
          await call(
            "/admin/players/directory?search=player%40local.invalid&signed_in=true&verified=true",
            root.cookie,
          )
        ).data.total,
        1,
      );
      for (const query of [
        "status=unknown",
        "verified=maybe",
        "signed_in=0",
        "page=-1",
        "page=1.5",
        "page=9007199254740991",
        "search=" + "x".repeat(101),
        "status=active&status=blocked",
      ]) {
        assert.equal(
          (await call(`/admin/players/directory?${query}`, root.cookie)).status,
          400,
          query,
        );
      }
      assert.equal((await call("/admin/players/directory")).status, 401);
      assert.equal(
        (
          await call(
            "/admin/players/directory",
            player.cookie,
            undefined,
            "GET",
            "player",
          )
        ).status,
        403,
      );
      for (const suffix of [
        "",
        "/sessions",
        "/sessions/history",
        "/activities",
      ]) {
        assert.equal(
          (
            await call(
              `/admin/players/${root.data.user.id}${suffix}`,
              root.cookie,
            )
          ).status,
          404,
        );
      }
      assert.equal(
        (await call("/admin/players/not-an-id", root.cookie)).status,
        404,
      );
      const profile = await call(path, root.cookie);
      assert.equal(profile.data.player.birthdate, "1995-01-01");
      assert.equal(profile.data.player.signedIn, true);
      for (const secret of ["password", "token", "is_super_admin"])
        assert.equal(secret in profile.data.player, false);
      assert.equal(
        (await call("/admin/players?search=player", root.cookie)).data
          .players[0].name,
        "Alex Reyes",
      );
      assert.deepEqual((await call("/admin/players", root.cookie)).data, {
        players: [],
      });

      const unverifiedId = (await db.get<{ id: number }>(
        "SELECT id FROM users WHERE username='filter_0'",
      ))!.id;
      await call(
        `/admin/players/${unverifiedId}/status`,
        root.cookie,
        { active: false },
        "PUT",
      );
      await db.run(
        "INSERT INTO otps(user_id,code,expires,attempts,sent) VALUES(?,?,?,0,?)",
        unverifiedId,
        digest("123456"),
        Date.now() + 60000,
        Date.now(),
      );
      assert.equal(
        (
          await call(
            "/verify",
            "",
            { email: "filter0@example.com", code: "123456" },
            "POST",
            "player",
          )
        ).status,
        400,
      );
      assert.equal(
        (await db.get<{ verified: number }>(
          "SELECT verified FROM users WHERE id=?",
          unverifiedId,
        ))!.verified,
        0,
      );

      async function staff(name: string, permissions: string[]) {
        const role = await call("/admin/roles", root.cookie, {
          name,
          permissions,
        });
        assert.equal(role.status, 201);
        const account = await call("/admin/staff", root.cookie, {
          firstName: "Nina",
          lastName: "Reyes",
          email: `${name}@example.com`,
          password: "Orbit23!Delta",
          roleId: role.data.id,
          roomIds: [],
        });
        assert.equal(account.status, 201);
        const login = await call("/login", "", {
          email: `${name}@example.com`,
          password: "Orbit23!Delta",
        });
        return login;
      }
      const viewer = await staff("player-viewer", ["players.view"]);
      const blocker = await staff("player-blocker", [
        "players.view",
        "players.set_status",
      ]);
      const revoker = await staff("player-revoker", [
        "players.view",
        "players.end_sessions",
      ]);
      const actionsOnly = await staff("player-actions-only", [
        "players.set_status",
        "players.end_sessions",
      ]);
      const searcher = await staff("player-searcher", ["players.search"]);
      assert.equal(staffHome(viewer.data.user), "/admin/players");
      assert.equal(staffPageAllowed("/admin/players", viewer.data.user), true);
      assert.equal(
        staffPageAllowed("/admin/players", searcher.data.user),
        false,
      );
      assert.equal(
        (await call("/admin/players/directory", viewer.cookie)).data.metrics
          .total,
        30,
      );
      assert.equal(
        (await call(path + "/sessions/history", viewer.cookie)).status,
        200,
      );
      assert.equal(
        (await call(path + "/activities", viewer.cookie)).status,
        200,
      );
      assert.equal(
        (await call(path + "/status", viewer.cookie, { active: false }, "PUT"))
          .status,
        403,
      );
      assert.equal(
        (
          await call(
            path + "/status",
            actionsOnly.cookie,
            { active: false },
            "PUT",
          )
        ).status,
        403,
      );
      assert.equal(
        (await call("/admin/players/directory", searcher.cookie)).status,
        403,
      );
      assert.equal(
        (await call("/admin/players?search=player", searcher.cookie)).status,
        200,
      );
      assert.equal((await call(path, searcher.cookie)).status, 403);
      assert.equal(
        (
          await call(
            `/admin/players/${root.data.user.id}/status`,
            root.cookie,
            { active: false },
            "PUT",
          )
        ).status,
        404,
      );
      assert.equal(
        (await call(path + "/status", root.cookie, { active: "false" }, "PUT"))
          .status,
        400,
      );

      const sessionId = (await call(path + "/sessions", viewer.cookie)).data
        .sessions[0].id;
      assert.equal(
        (
          await call(
            `/admin/players/${expiredId}/sessions/${sessionId}`,
            revoker.cookie,
            undefined,
            "DELETE",
          )
        ).status,
        404,
      );
      for (const cookie of [
        viewer.cookie,
        blocker.cookie,
        actionsOnly.cookie,
      ]) {
        assert.equal(
          (
            await call(
              `${path}/sessions/${sessionId}`,
              cookie,
              undefined,
              "DELETE",
            )
          ).status,
          403,
        );
      }
      assert.equal(
        (
          await call(
            `${path}/sessions/${sessionId}`,
            revoker.cookie,
            undefined,
            "DELETE",
          )
        ).status,
        200,
      );
      assert.equal(
        (await call("/me", player.cookie, undefined, "GET", "player")).data
          .user,
        null,
      );
      assert.equal(
        (await call(path + "/sessions/history", viewer.cookie)).data.history[0]
          .end_reason,
        "revoked",
      );
      const revokeAudit = await db.get<{ action: string; target: string }>(
        "SELECT action,target FROM audit WHERE target=? AND action='Ended player session'",
        `Player #${id}`,
      );
      assert.ok(revokeAudit);
      assert.equal(
        (
          await call(
            `${path}/sessions/${sessionId}`,
            revoker.cookie,
            undefined,
            "DELETE",
          )
        ).status,
        404,
      );

      player = await playerLogin();
      const room = await call("/admin/rooms", root.cookie, {
        name: "Player tests",
        subtitle: "",
        duration: 30,
        min_bet: 100,
        max_bet: 10000,
      });
      const roomId = room.data.id;
      await call(`/admin/rooms/${roomId}/action`, root.cookie, {
        action: "start",
      });
      assert.equal(
        (
          await call(
            `/rooms/${roomId}/bets`,
            player.cookie,
            { side: "kara", amount: 1000 },
            "POST",
            "player",
          )
        ).status,
        201,
      );
      const balance = (await call(path, root.cookie)).data.player.balance;
      assert.equal(
        (await call(path + "/status", blocker.cookie, { active: false }, "PUT"))
          .status,
        200,
      );
      assert.equal(
        (await call(path, root.cookie)).data.player.balance,
        balance,
      );
      assert.equal(
        (await call(path + "/sessions", viewer.cookie)).data.sessions.length,
        0,
      );
      const blockedLogin = await playerLogin();
      assert.equal(blockedLogin.status, 401);
      assert.equal(blockedLogin.data.error, "Your account is blocked.");
      const wrongPassword = await call(
        "/login",
        "",
        { email: "player@local.invalid", password: "IncorrectPassword123!" },
        "POST",
        "player",
      );
      assert.equal(wrongPassword.status, 401);
      assert.equal(wrongPassword.data.error, "Incorrect email or password.");
      assert.equal(
        (
          await call(
            `/rooms/${roomId}/bets`,
            player.cookie,
            { side: "kara", amount: 1000 },
            "POST",
            "player",
          )
        ).status,
        401,
      );
      assert.equal(
        (await call(path + "/sessions/history", viewer.cookie)).data.history[0]
          .end_reason,
        "deactivated",
      );
      await call(path + "/status", blocker.cookie, { active: false }, "PUT");
      assert.equal(
        (await db.get<{ n: number }>(
          "SELECT COUNT(*) n FROM audit WHERE target=? AND action='Blocked player'",
          `Player #${id}`,
        ))!.n,
        1,
      );
      await db.run(
        "UPDATE rooms SET status='closed',closes_at=? WHERE id=?",
        Date.now() - 1,
        roomId,
      );
      assert.equal(
        (
          await call(`/admin/rooms/${roomId}/action`, root.cookie, {
            action: "settle",
            result: "kara",
            round_number: 1,
          })
        ).status,
        200,
      );
      assert.equal(
        (await call(path, root.cookie)).data.player.balance,
        balance + 950,
      );
      assert.equal(
        (await call(path + "/status", blocker.cookie, { active: true }, "PUT"))
          .status,
        200,
      );
      assert.equal(
        (await call(path + "/sessions", viewer.cookie)).data.sessions.length,
        0,
      );
      assert.equal(
        (await call("/me", player.cookie, undefined, "GET", "player")).data
          .user,
        null,
      );
      player = await playerLogin();
      assert.equal(player.status, 200);
      const activity = (await call(path + "/activities", viewer.cookie)).data
        .activities as PlayerActivity[];
      assert.ok(activity.some((entry) => entry.action === "Blocked player"));
      assert.ok(activity.some((entry) => entry.action === "Unblocked player"));
      assert.ok(activity.some((entry) => entry.action === "Signed in"));
      assert.ok(activity.some((entry) => entry.end_reason === "deactivated"));
      const payout = activity.find((entry) => entry.action === "Bet settled")!;
      assert.equal(payout.payout, 950);
      assert.equal(payout.result, "kara");
      assert.equal(
        (
          await call(path + "/activities?kind=account", viewer.cookie)
        ).data.activities.every(
          (entry: PlayerActivity) => entry.kind === "account",
        ),
        true,
      );
      for (const query of [
        "kind=unknown",
        "before=invalid",
        "before=9007199254740992:1:1",
      ])
        assert.equal(
          (await call(`${path}/activities?${query}`, viewer.cookie)).status,
          400,
        );

      // Same timestamps across sources must still paginate without gaps or duplicates.
      const stamp = Date.now() + 1000;
      const tiedAudit = (await db.get<{ id: number }>(
        "INSERT INTO audit(admin_id,action,created,outcome,actor_name,actor_kind,target) VALUES(?,'Unblocked player',?,'success','Fixture staff','staff',?) RETURNING id",
        root.data.user.id,
        stamp,
        `Player #${id}`,
      ))!.id;
      const tiedHistory = (await db.get<{ id: number }>(
        "INSERT INTO session_history(session_id,user_id,created,last_seen,expires,ended,end_reason) VALUES('tied-timeline-fixture',?,?,?,?,?,'logout') RETURNING id",
        id,
        stamp,
        stamp,
        stamp + 1000,
        stamp,
      ))!.id;
      for (let n = 0; n < 35; n++)
        await db.run(
          "INSERT INTO bets(user_id,room_id,round_number,side,amount,created) VALUES(?,?,99,'krus',100,?)",
          id,
          roomId,
          stamp,
        );
      const seen = new Set<string>();
      let before: string | null = null,
        count = 0;
      do {
        const response = await call(
          `${path}/activities${before ? "?before=" + encodeURIComponent(before) : ""}`,
          viewer.cookie,
        );
        assert.equal(response.status, 200);
        for (const entry of response.data.activities as PlayerActivity[]) {
          const key = `${entry.source}:${entry.source_id}`;
          assert.equal(seen.has(key), false);
          seen.add(key);
          if (entry.round_number === 99) count++;
        }
        before = response.data.nextCursor;
      } while (before);
      assert.equal(count, 35);
      assert.equal(seen.has(`5:${tiedAudit}`), true);
      assert.equal(seen.has(`3:${tiedHistory}`), true);
      assert.equal(seen.has(`4:${tiedHistory}`), true);
      const safe = JSON.stringify(
        (await call(path + "/sessions/history", root.cookie)).data,
      );
      assert.equal(safe.includes(player.cookie.split("=")[1]!), false);
      assert.equal(safe.includes("password"), false);

      await t.test("blocking serializes with sign-in and betting", async () => {
        const current = (await call(path + "/sessions", root.cookie)).data
          .sessions[0];
        await call(
          `${path}/sessions/${current.id}`,
          root.cookie,
          undefined,
          "DELETE",
        );
        const [blocked, signingIn] = await Promise.all([
          call(path + "/status", blocker.cookie, { active: false }, "PUT"),
          playerLogin(),
        ]);
        assert.equal(blocked.status, 200);
        assert.ok([200, 401].includes(signingIn.status));
        assert.equal(
          (await db.get<{ n: number }>(
            "SELECT COUNT(*) n FROM sessions WHERE user_id=?",
            id,
          ))!.n,
          0,
        );
        await call(path + "/status", blocker.cookie, { active: true }, "PUT");
        player = await playerLogin();
        assert.equal(player.status, 200);
        await call(`/admin/rooms/${roomId}/action`, root.cookie, {
          action: "start",
        });
        const place = () =>
          call(
            `/rooms/${roomId}/bets`,
            player.cookie,
            { side: "kara", amount: 100 },
            "POST",
            "player",
          );
        if (backend === "postgres") {
          let pending: ReturnType<typeof place> | undefined;
          await db.transaction(async () => {
            await db.getForUpdate("SELECT id FROM rooms WHERE id=?", roomId);
            pending = place();
            let waiting = false;
            for (let attempt = 0; attempt < 100; attempt++) {
              await db.run("SELECT pg_stat_clear_snapshot()");
              waiting = !!(await db.get(
                "SELECT 1 FROM pg_stat_activity WHERE wait_event_type='Lock' AND query LIKE 'SELECT * FROM rooms WHERE id=%'",
              ));
              if (waiting) break;
              await delay(20);
            }
            assert.equal(
              waiting,
              true,
              "bet must wait for the locked room after authenticating",
            );
            assert.equal(
              (
                await call(
                  path + "/status",
                  blocker.cookie,
                  { active: false },
                  "PUT",
                )
              ).status,
              200,
            );
          });
          assert.equal((await pending!).status, 403);
        } else {
          const [bet, block] = await Promise.all([
            place(),
            call(path + "/status", blocker.cookie, { active: false }, "PUT"),
          ]);
          assert.equal(block.status, 200);
          assert.ok([201, 401, 403].includes(bet.status));
        }
        assert.equal((await place()).status, 401);
        assert.equal(
          (await db.get<{ n: number }>(
            "SELECT COUNT(*) n FROM sessions WHERE user_id=?",
            id,
          ))!.n,
          0,
        );
      });
    },
  );
}
