import { seedJoinedPlayers } from "../helpers/presence.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { startTestServer } from "../helpers/server.ts";
import { postgresDatabase } from "../helpers/postgres.ts";
import { Database } from "../../server/database/index.ts";
import { coinWinner, tossCoins } from "../../server/utils/coinToss.ts";
import type { CoinFaces } from "../../shared/types/game.ts";

test("all eight three-coin combinations have the correct majority", () => {
  for (let bits = 0; bits < 8; bits++) {
    const coins = [0, 1, 2].map((i) =>
      bits & (1 << i) ? "kara" : "krus",
    ) as CoinFaces;
    assert.equal(
      coinWinner(coins),
      [3, 5, 6, 7].includes(bits) ? "kara" : "krus",
    );
  }
  for (let i = 0; i < 20; i++) {
    const coins = tossCoins();
    assert.equal(coins.length, 3);
    assert.ok(coins.every((side) => side === "kara" || side === "krus"));
  }
});

for (const backend of ["sqlite", "postgres"]) {
  test(
    `${backend}: algorithm rounds, automation, recovery and access`,
    {
      skip: backend === "postgres" && !process.env.TEST_DATABASE_URL,
    },
    async (t) => {
      let server: Awaited<ReturnType<typeof startTestServer>>;
      let db: Database;
      let peer: Awaited<ReturnType<typeof startTestServer>> | undefined;
      const url =
        backend === "postgres"
          ? await postgresDatabase(t, async () => {
              await peer?.stop(false);
              await db?.close();
              await server?.stop();
            })
          : "";
      server = await startTestServer(undefined, url);
      db = new Database({ url, file: join(server.dataDir, "game.sqlite") });
      if (!url)
        t.after(async () => {
          await peer?.stop(false);
          await db.close();
          await server.stop();
        });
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
            "X-KK-Portal": cookie.startsWith("kk_session=")
              ? "player"
              : "admin",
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
          cookie: response.headers.get("set-cookie")?.split(";")[0] ?? "",
        };
      }
      const admin = (
        await call("/login", "", {
          email: "admin@local.invalid",
          password: "MidnightAdmin123!",
        })
      ).cookie;
      const player = (
        await call("/login", "kk_session=", {
          email: "player@local.invalid",
          password: "MidnightPlayer123!",
        })
      ).cookie;
      const settings = {
        name: "Algorithm",
        subtitle: "",
        duration: 5,
        min_bet: 100,
        max_bet: 10000,
        game_mode: "algorithm",
      };
      async function create(extra: object = {}) {
        const response = await call("/admin/rooms", admin, {
          ...settings,
          ...extra,
        });
        assert.equal(response.status, 201, JSON.stringify(response.data));
        return response.data.id as number;
      }
      const room = async (id: number, cookie = admin) => {
        await seedJoinedPlayers(db, id);
        return (await call(`/rooms/${id}`, cookie)).data.room;
      };
      const action = async (
        id: number,
        action: string,
        extra: object = {},
        cookie = admin,
      ) => {
        if (action === "final" && !Object.hasOwn(extra, "round_number"))
          extra = { round_number: (await room(id)).round_number, ...extra };
        return call(`/admin/rooms/${id}/action`, cookie, { action, ...extra });
      };
      const record = (id: number) =>
        db.get<any>("SELECT * FROM rooms WHERE id=?", id);
      async function until(check: () => Promise<boolean>, label: string) {
        const deadline = Date.now() + 8000;
        while (Date.now() < deadline) {
          if (await check()) return;
          await delay(50);
        }
        assert.fail(`Timed out: ${label}\n${server.output()}`);
      }
      async function close(id: number) {
        await db.run(
          "UPDATE rooms SET closes_at=? WHERE id=?",
          Date.now() - 1,
          id,
        );
        await Promise.all(Array.from({ length: 6 }, () => room(id)));
        assert.equal((await record(id)).status, "closed");
      }
      async function settle(id: number) {
        await db.run(
          "UPDATE rooms SET toss_reveals_at=? WHERE id=?",
          Date.now() - 1,
          id,
        );
        await until(
          async () => (await record(id)).status === "settled",
          "settlement",
        );
      }

      await t.test(
        "creation defaults, validation, immutable mode and no feed/detection paths",
        async () => {
          const live = await room(1);
          assert.equal(live.game_mode, "live");
          assert.equal(live.auto_toss, false);
          const id = await create();
          const fresh = await room(id);
          assert.equal(fresh.auto_toss_delay, 30);
          assert.equal(fresh.auto_toss, false);
          assert.equal(fresh.coin_faces, null);
          for (const extra of [
            { game_mode: "invalid" },
            { auto_toss_delay: 4 },
            { auto_toss_delay: 301 },
            { auto_toss_delay: 5.5 },
            { auto_toss_delay: "30" },
          ])
            assert.equal(
              (await call("/admin/rooms", admin, { ...settings, ...extra }))
                .status,
              400,
            );
          assert.equal(
            (
              await call(
                `/admin/rooms/${id}`,
                admin,
                { ...settings, game_mode: "live" },
                "PUT",
              )
            ).status,
            400,
          );
          assert.equal(
            (
              await call(
                `/admin/rooms/${id}`,
                admin,
                { ...settings, game_mode: undefined, auto_toss_delay: 17 },
                "PUT",
              )
            ).status,
            200,
          );
          assert.equal((await room(id)).game_mode, "algorithm");
          assert.equal((await room(id)).auto_toss_delay, 17);
          for (const [path, body] of [
            ["stream", { stream_provider: "off", srs_whep_url: "" }],
            [
              "staff-stream",
              { staff_stream_provider: "off", staff_srs_whep_url: "" },
            ],
            ["detection", { mode: "off", roi: [0, 0, 1, 1] }],
          ] as const)
            assert.equal(
              (await call(`/admin/rooms/${id}/${path}`, admin, body, "PUT"))
                .status,
              400,
            );
          assert.equal(
            (await call(`/admin/rooms/${id}/detection`, admin)).status,
            400,
          );
          assert.equal(
            (
              await call(`/admin/rooms/${id}/detection`, admin, {
                action: "retry",
                round_number: 1,
              })
            ).status,
            400,
          );
          assert.equal((await action(1, "auto_start")).status, 400);
        },
      );

      await t.test(
        "locked faces are available only after betting closes, late bets fail and settlement pays once",
        async () => {
          const id = await create();
          assert.equal((await action(id, "start")).status, 200);
          assert.equal((await room(id, player)).coin_faces, null);
          const before = (await call("/me", player)).data.user.balance;
          for (const side of ["kara", "krus"])
            assert.equal(
              (await call(`/rooms/${id}/bets`, player, { side, amount: 1000 }))
                .status,
              201,
            );
          await close(id);
          const saved = await record(id);
          const faces = JSON.parse(saved.coin_faces);
          assert.equal(saved.toss_reveals_at - saved.toss_started_at, 4500);
          assert.equal(faces.length, 3);
          for (const cookie of [admin, player, ""])
            assert.deepEqual((await room(id, cookie)).coin_faces, faces);
          assert.equal((await room(id, player)).result, null);
          assert.equal(
            (
              await call(`/rooms/${id}/bets`, player, {
                side: "kara",
                amount: 100,
              })
            ).status,
            400,
          );
          assert.equal(
            (await action(id, "settle", { result: "kara", round_number: 1 }))
              .status,
            400,
          );
          await settle(id);
          const finished = await room(id);
          assert.deepEqual(finished.coin_faces, faces);
          assert.equal(finished.result, coinWinner(faces));
          assert.deepEqual(finished.history[0].coin_faces, faces);
          assert.equal(finished.history[0].fee, 100);
          assert.equal(finished.next_round_at, null);
          assert.equal(
            (await call("/me", player)).data.user.balance,
            before - 100,
          );
          const audit = await db.get<any>(
            "SELECT * FROM audit WHERE room_id=? AND action LIKE 'Confirmed%'",
            id,
          );
          assert.equal(audit.actor_kind, "system");
          await delay(1100);
          assert.equal(
            (
              await db.get<any>(
                "SELECT COUNT(*) n FROM rounds WHERE room_id=?",
                id,
              )
            ).n,
            1,
          );
          assert.equal((await record(id)).round_number, 1);
          assert.equal(
            (await call("/me", player)).data.user.balance,
            before - 100,
          );
        },
      );

      await t.test("no winning bets pays zero and keeps the original stakes deducted", async () => {
        const id = await create();
        await action(id, "start");
        const before = (await call("/me", player)).data.user.balance;
        await call(`/rooms/${id}/bets`, player, { side: "kara", amount: 1000 });
        await close(id);
        // Fix the persisted outcome to exercise the no-winner path without a random assertion.
        await db.run(
          "UPDATE rooms SET coin_faces=? WHERE id=?",
          JSON.stringify(["krus", "krus", "kara"]),
          id,
        );
        await settle(id);
        assert.equal((await call("/me", player)).data.user.balance, before - 1000);
        assert.equal((await room(id)).history[0].fee, 0);
      });

      await t.test(
        "automatic pause, repeated start, final during betting and final during pause",
        async () => {
          const id = await create({ duration: 300, auto_toss_delay: 17 });
          await action(id, "auto_start");
          assert.equal((await room(id)).status, "betting");
          assert.equal(
            (
              await call(`/rooms/${id}/bets`, player, {
                side: "kara",
                amount: 100,
                round_number: 1,
              })
            ).status,
            201,
          );
          await action(id, "auto_start");
          assert.equal((await record(id)).round_number, 1);
          assert.equal(
            (await call(`/admin/rooms/${id}`, admin, settings, "PUT")).status,
            400,
          );
          await close(id);
          await settle(id);
          const paused = await record(id);
          assert.ok(paused.next_round_at >= Date.now() + 15000);
          await db.run(
            "UPDATE rooms SET next_round_at=? WHERE id=?",
            Date.now() - 1,
            id,
          );
          await until(
            async () => (await record(id)).round_number === 2,
            "next round",
          );
          const next = await room(id);
          assert.equal(next.status, "betting");
          assert.equal(next.coin_faces, null);
          assert.equal(next.next_round_at, null);
          const balance = (await call("/me", player)).data.user.balance;
          const stale = await call(`/rooms/${id}/bets`, player, {
            side: "kara",
            amount: 100,
            round_number: 1,
          });
          assert.equal(stale.status, 409);
          assert.match(stale.data.error, /round has ended/);
          for (const round_number of [0, -1, 1.5, "2", null])
            assert.equal(
              (
                await call(`/rooms/${id}/bets`, player, {
                  side: "kara",
                  amount: 100,
                  round_number,
                })
              ).status,
              400,
            );
          assert.equal((await call("/me", player)).data.user.balance, balance);
          assert.equal(
            (
              await db.get<any>(
                "SELECT COUNT(*) n FROM bets WHERE room_id=?",
                id,
              )
            ).n,
            1,
          );
          assert.equal(
            (
              await call(`/rooms/${id}/bets`, player, {
                side: "krus",
                amount: 100,
                round_number: 2,
              })
            ).status,
            201,
          );
          await action(id, "final");
          assert.equal((await room(id)).status, "betting");
          await close(id);
          await settle(id);
          assert.equal((await record(id)).next_round_at, null);
          await action(id, "auto_start");
          await close(id);
          await settle(id);
          await action(id, "final");
          const stopped = await room(id);
          assert.equal(stopped.auto_toss, false);
          assert.equal(stopped.next_round_at, null);
          assert.equal(stopped.status, "settled");
        },
      );

      await t.test(
        "final preserves the active toss, prevents stop/break bypasses and permits explicit restarts",
        async () => {
          const id = await create({ duration: 300 });
          await action(id, "start");
          await action(id, "auto_start");
          const active = await record(id);
          assert.equal(active.round_number, 1);
          assert.equal((await action(id, "auto_stop")).status, 400);
          assert.equal(
            (await action(id, "final", { round_number: undefined })).status,
            409,
          );
          assert.equal(
            (await action(id, "final", { round_number: 0 })).status,
            409,
          );
          assert.equal((await record(id)).auto_toss, 1);
          await close(id);
          const tossing = await record(id);
          assert.equal((await action(id, "final")).status, 200);
          const final = await record(id);
          assert.equal(final.round_number, tossing.round_number);
          assert.equal(final.closes_at, tossing.closes_at);
          assert.equal(final.coin_faces, tossing.coin_faces);
          assert.equal(final.toss_reveals_at, tossing.toss_reveals_at);
          assert.equal(final.auto_toss, 0);
          assert.equal(final.final, 1);
          assert.equal((await action(id, "auto_start")).status, 400);
          await settle(id);
          assert.equal((await record(id)).next_round_at, null);
          await delay(1100);
          assert.equal((await record(id)).round_number, 1);
          assert.equal((await action(id, "start")).status, 200);
          const manual = await record(id);
          assert.equal(manual.round_number, 2);
          assert.equal(manual.final, 0);
          assert.equal(manual.auto_toss, 0);
          await close(id);
          await settle(id);
          assert.equal((await record(id)).next_round_at, null);
          assert.equal((await action(id, "auto_start")).status, 200);
          await close(id);
          await settle(id);
          const paused = await record(id);
          assert.equal((await action(id, "break")).status, 400);
          assert.equal((await action(id, "auto_stop")).status, 400);
          assert.equal((await record(id)).auto_toss, 1);
          assert.equal((await action(id, "final")).status, 200);
          const finished = await record(id);
          assert.equal(finished.status, "settled");
          assert.equal(finished.round_number, paused.round_number);
          assert.equal(finished.auto_toss, 0);
          assert.equal(finished.final, 1);
          assert.equal(finished.next_round_at, null);
          assert.equal((await action(id, "auto_start")).status, 200);
          const resumed = await record(id);
          assert.equal(resumed.round_number, paused.round_number + 1);
          assert.equal(resumed.final, 0);
          assert.equal(resumed.auto_toss, 1);
          assert.equal(
            (await action(id, "final", { round_number: paused.round_number }))
              .status,
            409,
          );
          assert.equal((await record(id)).final, 0);
          await action(id, "final");
          await close(id);
          await settle(id);
        },
      );

      await t.test(
        "automation permissions and assigned-room access",
        async () => {
          const id = await create({ duration: 300 });
          assert.equal(
            (await action(id, "auto_start", {}, player)).status,
            403,
          );
          const role = (await db.get<any>(
            "INSERT INTO staff_roles(name) VALUES('Auto starter') RETURNING id",
          ))!.id;
          await db.run(
            "INSERT INTO role_permissions VALUES(?,?)",
            role,
            "rooms.view",
          );
          await db.run(
            "INSERT INTO role_permissions VALUES(?,?)",
            role,
            "rounds.start",
          );
          const password = (await db.get<any>(
            "SELECT password FROM users WHERE is_super_admin=1",
          ))!.password;
          const user = (await db.get<any>(
            "INSERT INTO users(username,password,first_name,last_name,birthdate,email,verified,role,staff_role_id) VALUES('starter',?,'Test','Starter','','starter@example.com',1,'admin',?) RETURNING id",
            password,
            role,
          ))!.id;
          const staff = (
            await call("/login", "", {
              email: "starter@example.com",
              password: "MidnightAdmin123!",
            })
          ).cookie;
          assert.equal((await action(id, "auto_start", {}, staff)).status, 403);
          await db.run("INSERT INTO staff_rooms VALUES(?,?)", user, id);
          assert.equal((await action(id, "auto_start", {}, staff)).status, 200);
          assert.equal((await action(id, "final", {}, staff)).status, 403);
          await db.run(
            "INSERT INTO role_permissions VALUES(?,?)",
            role,
            "rounds.final",
          );
          assert.equal((await action(id, "final", {}, staff)).status, 200);
          await close(id);
          await settle(id);
        },
      );

      await t.test(
        "restart and concurrent workers preserve outcomes and settle once",
        async () => {
          const id = await create({ duration: 300 });
          await action(id, "auto_start");
          assert.equal((await room(id, player)).coin_faces, null);
          const before = (await call("/me", player)).data.user.balance;
          for (const side of ["kara", "krus"])
            await call(`/rooms/${id}/bets`, player, { side, amount: 1000 });
          await close(id);
          const faces = (await record(id)).coin_faces;
          const expired = await create({ duration: 300 });
          await action(expired, "start");
          const dataDir = server.dataDir;
          await server.stop(false);
          await db.run(
            "UPDATE rooms SET closes_at=? WHERE id=?",
            Date.now() - 1,
            expired,
          );
          server = await startTestServer(dataDir, url);
          assert.equal((await record(id)).coin_faces, faces);
          const recovered = await room(expired);
          assert.equal(recovered.status, "closed");
          assert.deepEqual(
            recovered.coin_faces,
            JSON.parse((await record(expired)).coin_faces),
          );
          assert.equal(
            JSON.parse((await record(expired)).coin_faces).length,
            3,
          );
          peer = await startTestServer(dataDir, url);
          await settle(id);
          assert.deepEqual((await room(id)).coin_faces, JSON.parse(faces));
          assert.equal(
            (await call("/me", player)).data.user.balance,
            before - 100,
          );
          await delay(1200);
          assert.equal(
            (
              await db.get<any>(
                "SELECT COUNT(*) n FROM rounds WHERE room_id=?",
                id,
              )
            ).n,
            1,
          );
          assert.equal(
            (await call("/me", player)).data.user.balance,
            before - 100,
          );
          await peer.stop(false);
          peer = undefined;
          await server.stop(false);
          await db.run(
            "UPDATE rooms SET next_round_at=? WHERE id=?",
            Date.now() - 60000,
            id,
          );
          server = await startTestServer(dataDir, url);
          await until(
            async () => (await record(id)).round_number === 2,
            "resume overdue automatic round",
          );
          assert.equal((await room(id)).status, "betting");
          await action(id, "final");
        },
      );
    },
  );
}
