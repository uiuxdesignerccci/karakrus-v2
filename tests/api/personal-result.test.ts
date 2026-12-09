import { seedJoinedPlayers } from "../helpers/presence.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { startTestServer } from "../helpers/server.ts";
import { postgresDatabase } from "../helpers/postgres.ts";
import { Database } from "../../server/database/index.ts";

for (const backend of ["sqlite", "postgres"]) {
  test(
    `${backend}: private personal results aggregate every settled bet in both modes`,
    {
      skip: backend === "postgres" && !process.env.TEST_DATABASE_URL,
    },
    async (t) => {
      let server: Awaited<ReturnType<typeof startTestServer>>;
      let db: Database;
      const url =
        backend === "postgres"
          ? await postgresDatabase(t, async () => {
              await db?.close();
              await server?.stop();
            })
          : "";
      server = await startTestServer(undefined, url);
      db = new Database({ url, file: join(server.dataDir, "game.sqlite") });
      if (!url)
        t.after(async () => {
          await db.close();
          await server.stop();
        });
      async function call(path: string, cookie = "", body?: object) {
        const response = await fetch(server.url + "/api" + path, {
          method: body ? "POST" : "GET",
          headers: {
            "Content-Type": "application/json",
            cookie,
            "X-KK-Portal":
              cookie.startsWith("kk_admin_session=") ||
              (path === "/login" && (body as { email?: string })?.email === "admin@local.invalid")
                ? "admin"
                : "player",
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
        await call("/login", "", {
          email: "player@local.invalid",
          password: "MidnightPlayer123!",
        })
      ).cookie;
      await db.run(
        "INSERT INTO users(username,password,first_name,last_name,birthdate,email,verified) SELECT 'outcome-peer',password,'Outcome','Peer','1990-01-01','outcome-peer@local.invalid',1 FROM users WHERE username='player'",
      );
      const peer = (
        await call("/login", "", {
          email: "outcome-peer@local.invalid",
          password: "MidnightPlayer123!",
        })
      ).cookie;
      for (const game_mode of ["live", "algorithm"]) {
        async function create() {
          const created = await call("/admin/rooms", admin, {
            name: `Results ${game_mode}`,
            subtitle: "",
            game_mode,
            duration: 300,
            min_bet: 100,
            max_bet: 100000,
            auto_toss_delay: 5,
          });
          assert.equal(created.status, 201);
          const id = created.data.id;
          assert.equal(
            (
              await call(`/admin/rooms/${id}/action`, admin, {
                action: "start",
              })
            ).status,
            200,
          );
          return id;
        }
        async function bet(
          id: number,
          side: string,
          amount: number,
          cookie = player,
        ) {
          assert.equal(
            (
              await call(`/rooms/${id}/bets`, cookie, {
                side,
                amount,
                round_number: 1,
              })
            ).status,
            201,
          );
        }
        async function finish(id: number) {
          assert.equal(
            (await call(`/rooms/${id}`, player)).data.personal_result,
            null,
          );
          await seedJoinedPlayers(db, id);
          await db.run(
            "UPDATE rooms SET closes_at=? WHERE id=?",
            Date.now() - 1,
            id,
          );
          const closed = await call(`/rooms/${id}`, player);
          assert.equal(closed.data.room.status, "closed");
          assert.equal(closed.data.personal_result, null);
          if (game_mode === "live") {
            assert.equal(
              (
                await call(`/admin/rooms/${id}/action`, admin, {
                  action: "settle",
                  result: "kara",
                  round_number: 1,
                })
              ).status,
              200,
            );
          } else {
            await db.run(
              "UPDATE rooms SET coin_faces=?,toss_reveals_at=? WHERE id=?",
              '["kara","kara","krus"]',
              Date.now() - 1,
              id,
            );
          }
          for (let attempt = 0; attempt < 80; attempt++) {
            const snapshot = (await call(`/rooms/${id}`, player)).data;
            if (snapshot.room.status === "settled") return snapshot;
            await delay(50);
          }
          assert.fail("The round did not settle.");
        }
        await t.test(
          `${game_mode}: win, loss, and caller isolation`,
          async () => {
            const id = await create();
            await bet(id, "kara", 100);
            await bet(id, "krus", 100, peer);
            const data = await finish(id);
            assert.deepEqual(data.personal_result, {
              round_number: 1,
              amount: 100,
              payout: 190,
              result: "kara",
              outcome: "win",
            });
            assert.deepEqual(
              (await call(`/rooms/${id}`, peer)).data.personal_result,
              {
                round_number: 1,
                amount: 100,
                payout: 0,
                result: "kara",
                outcome: "loss",
              },
            );
            assert.equal(
              (await call(`/rooms/${id}`, admin)).data.personal_result,
              null,
            );
            assert.equal(
              (await call(`/rooms/${id}`)).data.personal_result,
              null,
            );
            assert.deepEqual(
              (await call(`/rooms/${id}`, player)).data.personal_result,
              data.personal_result,
            );
          },
        );
        await t.test(
          `${game_mode}: winning-side matches take precedence over negative or zero net return`,
          async () => {
            const id = await create();
            await bet(id, "kara", 100);
            await bet(id, "krus", 900);
            await bet(id, "kara", 100, peer);
            const summary = (await finish(id)).personal_result;
            assert.equal(summary.outcome, "win");
            assert.equal(summary.amount, 1000);
            assert.ok(summary.payout > 0 && summary.payout < summary.amount);
            const even = await create();
            await bet(even, "kara", 1000);
            await bet(even, "krus", 900);
            await bet(even, "krus", 100, peer);
            const equal = (await finish(even)).personal_result;
            assert.equal(equal.amount, equal.payout);
            assert.equal(equal.outcome, "win");
          },
        );
        await t.test(
          `${game_mode}: no-winner rounds are losses and non-bettors have no effect`,
          async () => {
            const id = await create();
            await bet(id, "krus", 100);
            assert.deepEqual((await finish(id)).personal_result, {
              round_number: 1,
              amount: 100,
              payout: 0,
              result: "kara",
              outcome: "loss",
            });
            // Model an imported settlement from the old refund rule.
            await db.run("UPDATE bets SET payout=amount WHERE room_id=? AND settled=1", id);
            assert.equal((await call(`/rooms/${id}`, player)).data.personal_result.outcome, "refund");
            const watching = await create();
            await bet(watching, "kara", 100, peer);
            assert.equal((await finish(watching)).personal_result, null);
          },
        );
        await t.test(
          `${game_mode}: the 50-bet history limit cannot hide a winning bet or change totals`,
          async () => {
            const id = await create();
            await bet(id, "kara", 100);
            for (let i = 0; i < 51; i++) await bet(id, "krus", 100);
            await bet(id, "kara", 100, peer);
            const data = await finish(id);
            assert.equal(data.bets.length, 50);
            assert.ok(
              data.bets.every(
                (entry: { side: string }) => entry.side === "krus",
              ),
            );
            assert.equal(data.personal_result.amount, 5200);
            assert.equal(data.personal_result.outcome, "win");
          },
        );
      }
    },
  );
}
