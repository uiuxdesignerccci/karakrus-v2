import { hash, digest } from "../../server/utils/security.ts";
import { startTestServer } from "../helpers/server.ts";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { initializeSQLite } from "../../server/database/sqlite.ts";
import { importSQLite } from "../../server/database/import-sqlite.ts";
import { Database } from "../../server/database/index.ts";
import { postgresDatabase } from "../helpers/postgres.ts";

for (const provider of ["srs", "youtube", "legacy", "missing"]) {
  const legacy = provider === "missing";
  test(
    `SQLite import (${provider}): exact data, IDs and rollback`,
    { skip: !process.env.TEST_DATABASE_URL },
    async (t) => {
      const dir = mkdtempSync(join(tmpdir(), "kara-import-"));
      t.after(() => rmSync(dir, { recursive: true, force: true }));
      const source = join(dir, "game.sqlite");
      const sqlite = new DatabaseSync(source);
      initializeSQLite(sqlite);
      const password = hash("preserved-password");
      sqlite.exec(`INSERT INTO users(id,username,password,first_name,last_name,birthdate,email,balance) VALUES(15,'Preserved','${password}','First','Last','1990-01-01','saved@example.com',123456);
      INSERT INTO rooms(id,name,subtitle,duration,min_bet,max_bet,stream_url) VALUES(88,'Preserved room','Old database',30,100,10000,'https://example.com/live.m3u8');
      UPDATE users SET verified=1;
      INSERT INTO sessions(token,user_id,expires) VALUES('${digest("preserved-session")}',15,4102444800000);
      INSERT INTO otps(user_id,code,expires,attempts,sent) VALUES(15,'otp-hash',4102444800000,2,1700000000000);
      INSERT INTO bets(id,user_id,room_id,round_number,side,amount,payout,settled,created) VALUES(45,15,88,1,'kara',1000,1900,1,1700000000000);
      INSERT INTO rounds(id,room_id,round_number,result,pool,fee,created) VALUES(46,88,1,'kara',2000,100,1700000000000);
      INSERT INTO settings VALUES('announcement','Preserved');
      INSERT INTO audit(id,admin_id,room_id,action,created) VALUES(47,15,88,'Preserved',1700000000000);
      INSERT INTO room_invitations VALUES(88,15,'accepted',NULL);
      INSERT INTO room_messages(id,room_id,user_id,text,created) VALUES(90,88,15,'Saved message',1700000000000);
      INSERT INTO room_reactions VALUES(90,15,'👍');
      INSERT INTO room_mutes VALUES(88,15);`);
      if (!legacy)
        sqlite
          .prepare(
            "INSERT INTO password_recoveries(user_id,password,expires,sent,reset_token) VALUES(?,?,?,?,?)",
          )
          .run(
            15,
            hash("temporary-password"),
            4102444800000,
            1700000000000,
            digest("recovery-token"),
          );
      else sqlite.exec("DROP TABLE password_recoveries");
      if (!legacy) {
        sqlite.exec(`INSERT INTO credit_purchases(id,user_id,request_id,mode,business_id,bundle_id,credits,price,fee,total,allowed_channels,status,created,credited_at)
          VALUES('purchase-preserved',15,'request-preserved','test','merchant','100',10000,10000,29,10029,'["GCASH"]','paid',1700000000000,1700000001000);
          INSERT INTO credit_receipts(mode,payment_id,purchase_id,amount,credits,created)
          VALUES('test','py-preserved','purchase-preserved',10029,10000,1700000001000);`);
      } else
        sqlite.exec("DROP TABLE credit_receipts; DROP TABLE credit_purchases");
      sqlite.exec(
        "INSERT INTO coin_detection_attempts(id,room_id,round_number,status,created,owner,lease_until,source_url,evidence,settle_at) VALUES('coin-audit',88,1,'proposed',1700000000000,'old-worker',4102444800000,'https://example.com/rtc/v1/whep/','{\"winner\":\"kara\"}',4102444800000)",
      );
      if (legacy) {
        sqlite.exec(
          "DROP TABLE push_deliveries; DROP TABLE push_subscriptions; DROP TABLE player_notifications",
        );
        sqlite.exec(
          "DROP TABLE room_presence; ALTER TABLE rooms DROP COLUMN min_players",
        );
        sqlite.exec("ALTER TABLE rounds DROP COLUMN coin_faces");
        sqlite.exec(
          "DROP TABLE session_history; DROP INDEX audit_target_created",
        );
        sqlite.exec("DROP INDEX sessions_id");
        for (const column of [
          "id",
          "device",
          "created",
          "last_seen",
          "location",
        ])
          sqlite.exec(`ALTER TABLE sessions DROP COLUMN ${column}`);
        for (const column of [
          "outcome",
          "actor_name",
          "actor_kind",
          "target",
          "status",
          "reason",
        ])
          sqlite.exec(`ALTER TABLE audit DROP COLUMN ${column}`);
        for (const column of [
          "stream_provider",
          "youtube_video_id",
          "srs_whep_url",
          "staff_stream_provider",
          "staff_srs_whep_url",
          "visibility",
          "coin_detection_mode",
          "coin_detection_roi",
          "game_mode",
          "auto_toss_delay",
          "auto_toss",
          "coin_faces",
          "toss_started_at",
          "toss_reveals_at",
          "next_round_at",
        ])
          sqlite.exec(`ALTER TABLE rooms DROP COLUMN ${column}`);
        for (const table of [
          "room_reactions",
          "room_messages",
          "room_invitations",
          "room_mutes",
          "coin_detection_attempts",
        ])
          sqlite.exec(`DROP TABLE ${table}`);
      } else {
        sqlite.exec(
          `UPDATE rooms SET stream_provider='${provider}',srs_whep_url='https://example.com/main/whep',staff_stream_provider='srs',staff_srs_whep_url='https://example.com/staff/whep',visibility='vip'`,
        );
      }
      if (!legacy)
        sqlite.exec(
          "INSERT INTO session_history(id,session_id,user_id,device,location,created,last_seen,expires,ended,end_reason) VALUES(1,'historical-ended',15,'Firefox on Linux','Cebu, Philippines',1000,2000,10000,3000,'logout')",
        );
      sqlite.exec("DROP INDEX sessions_user");
      sqlite
        .prepare("INSERT INTO sessions(token,user_id,expires) VALUES(?,15,?)")
        .run(digest("older-session"), Date.now() + 60000);
      sqlite
        .prepare("INSERT INTO sessions(token,user_id,expires) VALUES(?,15,?)")
        .run(digest("expired-session"), Date.now() - 1);
      if (!legacy)
        sqlite.exec(
          "INSERT INTO room_presence(room_id,user_id,client_id,session_id,expires) VALUES(88,15,'00000000-0000-4000-8000-000000000001','old-presence',4102444800000)",
        );
      sqlite.close();
      const original = readFileSync(source);
      let db: Database;
      let server: Awaited<ReturnType<typeof startTestServer>> | undefined;
      const url = await postgresDatabase(t, async () => {
        await server?.stop();
        await db?.close();
      });
      const counts = await importSQLite(source, url);
      assert.equal(counts.users, 1);
      assert.equal(counts.password_recoveries, legacy ? 0 : 1);
      assert.equal(counts.credit_purchases, legacy ? 0 : 1);
      assert.equal(counts.credit_receipts, legacy ? 0 : 1);
      assert.equal(counts.sessions, 1);
      assert.equal(counts.discarded_sessions, 2);
      assert.equal(counts.session_history, legacy ? 1 : 2);
      assert.equal(counts.rooms, 1);
      assert.equal(counts.room_presence, 0);
      assert.equal(counts.coin_detection_attempts, legacy ? 0 : 1);
      assert.equal(counts.room_messages, legacy ? 0 : 1);
      assert.deepEqual(readFileSync(source), original);
      db = new Database({ url });
      if (!legacy) {
        assert.deepEqual(
          await db.get(
            "SELECT total,fee,credits,status FROM credit_purchases WHERE id='purchase-preserved'",
          ),
          { total: 10029, fee: 29, credits: 10000, status: "paid" },
        );
        assert.deepEqual(
          await db.get(
            "SELECT amount,credits FROM credit_receipts WHERE payment_id='py-preserved'",
          ),
          { amount: 10029, credits: 10000 },
        );
      }
      if (!legacy) {
        const recovery = (await db.get<any>(
          "SELECT * FROM password_recoveries WHERE user_id=15",
        ))!;
        assert.equal(recovery.reset_token, digest("recovery-token"));
        assert.equal(recovery.expires, 4102444800000);
      }

      assert.deepEqual(await db.get("SELECT id,password,balance FROM users"), {
        id: 15,
        password,
        balance: 123456,
      });
      if (!legacy)
        assert.deepEqual(
          await db.get(
            "SELECT location,end_reason FROM session_history WHERE session_id='historical-ended'",
          ),
          { location: "Cebu, Philippines", end_reason: "logout" },
        );
      assert.deepEqual(await db.get("SELECT token,expires FROM sessions"), {
        token: digest("preserved-session"),
        expires: 4102444800000,
      });
      assert.deepEqual(
        await db.get("SELECT stream_provider,visibility FROM rooms"),
        {
          stream_provider: provider === "srs" ? "srs" : "off",
          visibility: legacy ? "public" : "vip",
        },
      );
      const mode = await db.get<any>(
        "SELECT game_mode,auto_toss,auto_toss_delay,min_players FROM rooms",
      );
      assert.equal(mode.game_mode, "live");
      assert.equal(mode.auto_toss, 0);
      assert.equal(mode.auto_toss_delay, 30);
      assert.equal(mode.min_players, 2);
      assert.equal(
        (await db.get<{ coin_detection_mode: string }>(
          "SELECT coin_detection_mode FROM rooms",
        ))!.coin_detection_mode,
        "off",
      );
      if (!legacy) {
        assert.deepEqual(
          await db.get(
            "SELECT status,lease_until,settle_at,evidence FROM coin_detection_attempts",
          ),
          {
            status: "unavailable",
            lease_until: 0,
            settle_at: null,
            evidence: '{"winner":"kara"}',
          },
        );
      }
      assert.equal(
        (await db.get<{ id: number }>(
          "INSERT INTO rooms(name,subtitle,duration,min_bet,max_bet) VALUES('Next','',30,100,10000) RETURNING id",
        ))!.id,
        89,
      );
      await assert.rejects(
        importSQLite(source, url),
        /empty application tables/,
      );
      if (!legacy) {
        const bundledUrl = await postgresDatabase(t);
        const imported = await promisify(execFile)(
          process.execPath,
          [".output/scripts/import-sqlite.mjs", source],
          {
            env: { ...process.env, DATABASE_URL: bundledUrl },
          },
        );
        assert.match(imported.stdout, /SQLite import committed/);
      }
      server = await startTestServer(undefined, url);
      const me = await fetch(server.url + "/api/me", {
        headers: { cookie: "kk_session=preserved-session" },
      });
      assert.equal(me.status, 200);
      assert.equal((await me.json()).user.id, 15);
      const login = await fetch(server.url + "/api/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: "kk_session=preserved-session",
        },
        body: JSON.stringify({
          email: "saved@example.com",
          password: "preserved-password",
        }),
      });
      assert.equal(login.status, 200);
      assert.equal((await login.json()).user.balance, 123456);
      await server.stop();
      server = undefined;
      const invalid = new DatabaseSync(source);
      invalid.exec("PRAGMA foreign_keys=OFF; UPDATE bets SET user_id=99999");
      invalid.close();
      let empty: Database;
      const emptyUrl = await postgresDatabase(t, async () => {
        await empty?.close();
      });
      await assert.rejects(importSQLite(source, emptyUrl), /foreign key/);
      empty = new Database({ url: emptyUrl });

      assert.equal(
        (await empty.get<{ n: number }>("SELECT COUNT(*) n FROM users"))!.n,
        0,
      );
      assert.equal(
        (await empty.get<{ n: number }>("SELECT COUNT(*) n FROM rooms"))!.n,
        0,
      );
      const unsafe = new DatabaseSync(source);
      unsafe.exec("UPDATE bets SET user_id=15; UPDATE users SET balance=1.5");
      unsafe.close();
      await assert.rejects(importSQLite(source, emptyUrl), /Invalid integer/);
    },
  );
}
