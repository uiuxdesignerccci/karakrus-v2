import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createECDH, randomBytes } from "node:crypto";
import { generateVAPIDKeys } from "web-push";
import { startTestServer } from "../helpers/server.ts";
import { postgresDatabase } from "../helpers/postgres.ts";
import { seedJoinedPlayers } from "../helpers/presence.ts";
import { Database } from "../../server/database/index.ts";

for (const backend of ["sqlite", "postgres"]) {
  test(
    `${backend}: player notifications persist, isolate recipients, and capture off-room results`,
    {
      skip: backend === "postgres" && !process.env.TEST_DATABASE_URL,
    },
    async (t) => {
      let server: Awaited<ReturnType<typeof startTestServer>>;
      let db: Database;
      const databaseUrl =
        backend === "postgres"
          ? await postgresDatabase(t, async () => {
              await server?.stop();
              await db?.close();
            })
          : "";
      server = await startTestServer(undefined, databaseUrl);
      db = new Database({
        url: databaseUrl,
        file: join(server.dataDir, "game.sqlite"),
      });
      if (!databaseUrl)
        t.after(async () => {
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
      let player = (
        await call("/login", "", {
          email: "player@local.invalid",
          password: "MidnightPlayer123!",
        })
      ).cookie;
      await db.run(
        "INSERT INTO users(username,password,first_name,last_name,birthdate,email,verified) SELECT 'notification-peer',password,'Notify','Peer','1990-01-01','notify-peer@local.invalid',1 FROM users WHERE username='player'",
      );
      const peer = (
        await call("/login", "", {
          email: "notify-peer@local.invalid",
          password: "MidnightPlayer123!",
        })
      ).cookie;
      const uid = (await call("/me", player)).data.user.id;
      const peerId = (await call("/me", peer)).data.user.id;
      const inbox = async (cookie = player) =>
        (await call("/notifications", cookie)).data;
      const matching = async (kind: string, room: number, cookie = player) =>
        (await inbox(cookie)).items.filter(
          (item: any) => item.kind === kind && item.room_id === room,
        );
      async function create(game_mode = "live", visibility = "public") {
        const result = await call("/admin/rooms", admin, {
          name: `Notifications ${game_mode}`,
          subtitle: "",
          duration: 300,
          min_bet: 100,
          max_bet: 100000,
          min_players: 1,
          game_mode,
          visibility,
          auto_toss_delay: 5,
        });
        assert.equal(result.status, 201);
        return result.data.id as number;
      }
      const action = (id: number, action: string, extra = {}) =>
        call(`/admin/rooms/${id}/action`, admin, {
          action,
          round_number: 1,
          ...extra,
        });
      const invite = (id: number, user_id = uid, action = "invite") =>
        call(`/admin/rooms/${id}/invitations`, admin, { user_id, action });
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

      assert.equal((await call("/notifications")).status, 401);
      assert.equal((await call("/notifications", admin)).status, 403);
      assert.equal(
        (await call("/notifications?before=bad", player)).status,
        400,
      );
      assert.equal(
        (await call("/notifications/read", player, { ids: [] })).status,
        400,
      );
      assert.deepEqual((await call("/push/config", player)).data, {
        enabled: false,
        publicKey: null,
      });
      assert.equal(
        (await call("/push/subscription", player, {}, "PUT")).status,
        503,
      );
      const publicRoom = await create();
      assert.equal((await matching("room_created", publicRoom)).length, 1);
      assert.equal(
        (await matching("room_created", publicRoom, peer)).length,
        1,
      );
      const vip = await create("live", "vip");
      assert.equal((await matching("room_created", vip)).length, 0);
      assert.equal((await invite(vip)).status, 200);
      assert.equal((await invite(vip)).status, 409);
      assert.equal((await matching("invitation", vip)).length, 1);
      assert.equal((await matching("invitation", vip, peer)).length, 0);
      assert.equal((await call(`/rooms/${vip}`, player)).status, 403);
      assert.equal(
        (await call(`/invitations/${vip}`, player, { action: "accept" }))
          .status,
        200,
      );
      assert.equal(
        (await call(`/admin/players/${uid}/coins`, admin, { amount: 125 }))
          .status,
        200,
      );
      assert.equal(
        (await inbox()).items.filter(
          (item: any) => item.kind === "coins_received",
        ).length,
        1,
      );
      assert.equal(
        (await inbox(peer)).items.filter(
          (item: any) => item.kind === "coins_received",
        ).length,
        0,
      );

      await seedJoinedPlayers(db, vip);
      assert.equal((await action(vip, "final")).status, 200);
      assert.equal((await matching("final_round", vip)).length, 1);
      assert.equal((await matching("final_round", vip, peer)).length, 0);
      await bet(vip, "kara", 100);
      await bet(vip, "krus", 100);
      await db.run(
        "DELETE FROM room_presence WHERE room_id=? AND user_id=?",
        vip,
        uid,
      );
      assert.equal((await invite(vip, uid, "revoke")).status, 200);
      assert.match(
        (await matching("access_changed", vip))[0].body,
        /existing bets will still settle/,
      );
      // Staff settlement is independent of whether the player still has a room tab open.
      await db.run(
        "UPDATE rooms SET status='closed',closes_at=NULL WHERE id=?",
        vip,
      );
      assert.equal(
        (await action(vip, "settle", { result: "kara" })).status,
        200,
      );
      const [result] = await matching("bet_result", vip);
      assert.deepEqual(result.settlement, {
        round_number: 1,
        amount: 200,
        payout: 190,
        result: "kara",
        outcome: "win",
      });
      assert.match(result.body, /net -0.1 coins/);
      assert.equal(result.destination, "/notifications");
      assert.equal((await call(`/rooms/${vip}`, player)).status, 403);
      assert.equal((await matching("access_changed", vip)).length, 2);
      assert.equal((await matching("room_ended", vip)).length, 1);
      assert.equal((await matching("bet_result", vip, peer)).length, 0);
      assert.equal(
        (await action(vip, "settle", { result: "kara" })).status,
        400,
      );
      assert.equal((await matching("bet_result", vip)).length, 1);
      assert.equal((await invite(vip)).status, 200);
      assert.equal((await matching("invitation", vip)).length, 2);
      assert.equal((await invite(vip, uid, "revoke")).status, 200);
      assert.equal((await matching("access_changed", vip)).length, 3);

      const virtual = await create("algorithm");
      await seedJoinedPlayers(db, virtual);
      assert.equal((await action(virtual, "start")).status, 200);
      await bet(virtual, "krus", 100);
      await bet(virtual, "krus", 200);
      await bet(virtual, "kara", 100, peer);
      await db.run(
        "DELETE FROM room_presence WHERE room_id=? AND user_id=?",
        virtual,
        uid,
      );
      assert.equal((await action(virtual, "final")).status, 200);
      assert.equal((await matching("final_round", virtual)).length, 1);
      assert.equal((await matching("final_round", virtual, peer)).length, 1);
      assert.equal((await action(virtual, "final")).status, 200);
      assert.equal((await matching("final_round", virtual)).length, 1);
      await db.run(
        'UPDATE rooms SET status=\'closed\',coin_faces=\'["kara","kara","krus"]\',toss_reveals_at=? WHERE id=?',
        Date.now() - 1,
        virtual,
      );
      for (
        let attempt = 0;
        attempt < 80 && !(await matching("bet_result", virtual)).length;
        attempt++
      )
        await delay(50);
      assert.deepEqual((await matching("bet_result", virtual))[0].settlement, {
        round_number: 1,
        amount: 300,
        payout: 0,
        result: "kara",
        outcome: "loss",
      });
      assert.equal((await matching("room_ended", virtual)).length, 1);
      assert.match((await matching("room_ended", virtual))[0].body, /reopen/);
      assert.equal(
        (await matching("bet_result", virtual, peer))[0].settlement.payout,
        380,
      );
      assert.equal((await action(virtual, "start")).status, 200);
      assert.equal((await matching("room_created", virtual)).length, 1);

      // A loss is still recorded when nobody backed the winning side.
      assert.equal((await action(publicRoom, "start")).status, 200);
      await bet(publicRoom, "krus", 100);
      await db.run("UPDATE rooms SET status='closed' WHERE id=?", publicRoom);
      assert.equal(
        (await action(publicRoom, "settle", { result: "kara" })).status,
        200,
      );
      assert.equal(
        (await matching("bet_result", publicRoom))[0].settlement.outcome,
        "loss",
      );
      assert.equal(
        (await matching("bet_result", publicRoom))[0].settlement.payout,
        0,
      );

      const beforeRead = await inbox();
      const foreignId = (await inbox(peer)).items[0].id;
      await call("/notifications/read", player, {
        ids: [foreignId, beforeRead.items[0].id],
      });
      assert.equal((await inbox()).unreadCount, beforeRead.unreadCount - 1);
      assert.equal((await inbox(peer)).items[0].read_at, null);
      const readStates = (
        await call(
          `/notifications/read?ids=${foreignId},${beforeRead.items[0].id}`,
          player,
        )
      ).data.items;
      assert.equal(readStates.length, 1);
      assert.equal(readStates[0].id, beforeRead.items[0].id);
      assert.ok(readStates[0].read_at);
      assert.equal(
        (await call("/notifications/read?ids=bad", player)).status,
        400,
      );
      await call("/notifications/read", player, {
        all: true,
        through: beforeRead.latestId,
      });
      assert.equal((await inbox()).unreadCount, 0);
      // Pagination and all-read's boundary must preserve later events.
      for (let index = 0; index < 33; index++)
        await db.run(
          "INSERT INTO player_notifications(user_id,event_key,kind,title,body,created) VALUES(?,?,'coins_received','Saved update','Saved body',?)",
          uid,
          `fixture-${index}`,
          Date.now(),
        );
      const first = await inbox();
      assert.equal(first.items.length, 30);
      assert.ok(first.nextCursor);
      const older = (
        await call(`/notifications?before=${first.nextCursor}`, player)
      ).data;
      assert.ok(older.items.length);
      assert.ok(older.items.every((item: any) => item.id < first.nextCursor));
      await call("/notifications/read", player, {
        all: true,
        through: beforeRead.latestId,
      });
      assert.equal((await inbox()).unreadCount, 33);
      const directory = server.dataDir;
      await server.stop(false);
      server = await startTestServer(directory, databaseUrl);
      assert.equal((await inbox()).unreadCount, 33);

      // Configure push only after source events: subscription must not backfill them.
      const keys = generateVAPIDKeys();
      await server.stop(false);
      server = await startTestServer(directory, databaseUrl, {
        VAPID_PUBLIC_KEY: keys.publicKey,
        VAPID_PRIVATE_KEY: keys.privateKey,
        VAPID_SUBJECT: "mailto:push@example.com",
      });
      assert.deepEqual((await call("/push/config", player)).data, {
        enabled: true,
        publicKey: keys.publicKey,
      });
      assert.equal((await call("/push/config", admin)).status, 403);
      const ecdh = createECDH("prime256v1");
      ecdh.generateKeys();
      const subscription = {
        endpoint: "https://fcm.googleapis.com/fcm/send/notification-test",
        keys: {
          p256dh: ecdh.getPublicKey().toString("base64url"),
          auth: randomBytes(16).toString("base64url"),
        },
      };
      assert.equal(
        (
          await call(
            "/push/subscription",
            player,
            { ...subscription, endpoint: "https://127.0.0.1/push" },
            "PUT",
          )
        ).status,
        400,
      );
      assert.equal(
        (await call("/push/subscription", player, subscription, "PUT")).status,
        200,
      );
      assert.equal(
        (await call("/push/subscription", player, subscription, "PUT")).status,
        200,
      );
      assert.equal(
        (await db.get<{ n: number }>(
          "SELECT COUNT(*) n FROM push_subscriptions",
        ))!.n,
        1,
      );
      assert.equal(
        (await db.get<{ n: number }>("SELECT COUNT(*) n FROM push_deliveries"))!
          .n,
        0,
      );
      assert.equal(
        (await call("/push/subscription", peer, subscription, "PUT")).status,
        409,
      );
      await call(
        "/push/subscription",
        peer,
        { endpoint: subscription.endpoint },
        "DELETE",
      );
      assert.equal(
        (await db.get<{ n: number }>(
          "SELECT COUNT(*) n FROM push_subscriptions",
        ))!.n,
        1,
      );
      await call(
        "/push/subscription",
        player,
        { endpoint: subscription.endpoint },
        "DELETE",
      );
      assert.equal(
        (await db.get<{ n: number }>(
          "SELECT COUNT(*) n FROM push_subscriptions",
        ))!.n,
        0,
      );
      await call("/push/subscription", player, subscription, "PUT");
      await call("/logout", player, {});
      assert.equal(
        (await db.get<{ n: number }>(
          "SELECT COUNT(*) n FROM push_subscriptions",
        ))!.n,
        0,
      );
      assert.equal((await call("/notifications", player)).status, 401);
      player = (
        await call("/login", "", {
          email: "player@local.invalid",
          password: "MidnightPlayer123!",
        })
      ).cookie;
      assert.equal((await inbox()).unreadCount, 33);
      assert.ok(peerId);
    },
  );
}
