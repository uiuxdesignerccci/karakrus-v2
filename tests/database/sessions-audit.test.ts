import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { Database } from "../../server/database/index.ts";
import { postgresDatabase } from "../helpers/postgres.ts";
import { initializeSQLite } from "../../server/database/sqlite.ts";

test("legacy session and audit upgrade preserves one cookie per account and unknown historical metadata", () => {
  const db = new DatabaseSync(":memory:");
  try {
    initializeSQLite(db);
    db.exec("DROP TABLE push_deliveries; DROP TABLE push_subscriptions; DROP TABLE player_notifications");
    db.exec(
      "DROP INDEX audit_target_created; DROP INDEX sessions_user; DROP INDEX sessions_id; ALTER TABLE sessions DROP COLUMN id; ALTER TABLE sessions DROP COLUMN device; ALTER TABLE sessions DROP COLUMN created; ALTER TABLE sessions DROP COLUMN last_seen;",
    );
    for (const column of [
      "outcome",
      "actor_name",
      "actor_kind",
      "target",
      "status",
      "reason",
    ])
      db.exec(`ALTER TABLE audit DROP COLUMN ${column}`);
    db.exec(
      "INSERT INTO users(id,username,password,first_name,last_name,birthdate,email) VALUES(1,'legacy','password-hash','Old','User','','old@example.com'); INSERT INTO audit(admin_id,room_id,action,created) VALUES(1,NULL,'Historical',1000)",
    );
    const insert = db.prepare(
      "INSERT INTO sessions(token,user_id,expires) VALUES(?,?,?)",
    );
    const now = Date.now();
    insert.run("older", 1, now + 10000);
    insert.run("newer-a", 1, now + 30000);
    insert.run("newer-b", 1, now + 30000);
    insert.run("expired", 1, Date.now() - 1);
    initializeSQLite(db);
    const rows = db.prepare("SELECT * FROM sessions").all();
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.token, "newer-b");
    assert.match(String(rows[0]!.id), /^[a-f0-9]{32}$/);
    assert.equal(rows[0]!.created, null);
    assert.equal(rows[0]!.device, null);
    assert.deepEqual(
      db
        .prepare(
          "SELECT session_id,location,created,ended FROM session_history",
        )
        .all()
        .map((row) => ({ ...row })),
      [{ session_id: rows[0]!.id, location: null, created: null, ended: null }],
    );
    const historyColumns = db
      .prepare("PRAGMA table_info(session_history)")
      .all()
      .map((column) => column.name);
    assert.equal(historyColumns.includes("token"), false);
    assert.equal(historyColumns.includes("ip_address"), false);
    const historical = db.prepare("SELECT * FROM audit").get()!;
    assert.equal(historical.outcome, "unknown");
    assert.equal(historical.actor_name, null);
    initializeSQLite(db);
    assert.deepEqual(db.prepare("SELECT * FROM sessions").all(), rows);
    assert.throws(
      () =>
        db
          .prepare(
            "INSERT INTO sessions(token,user_id,expires) VALUES('extra',1,?)",
          )
          .run(Date.now() + 99999),
      /UNIQUE/,
    );
  } finally {
    db.close();
  }
});

test(
  "PostgreSQL upgrade retains the latest legacy session and preserves unknown audit outcomes",
  { skip: !process.env.TEST_DATABASE_URL },
  async (t) => {
    let db: Database | undefined;
    const url = await postgresDatabase(t, async () => {
      await db?.close();
    });
    db = new Database({ url });
    await db.initialized();
    await db.run("DROP TABLE push_deliveries");
    await db.run("DROP TABLE push_subscriptions");
    await db.run("DROP TABLE player_notifications");
    await db.run("DROP TABLE session_history");
    await db.run("ALTER TABLE sessions DROP COLUMN location");
    await db.run("DROP INDEX sessions_user");
    await db.run("DROP INDEX sessions_id");
    for (const column of ["id", "device", "created", "last_seen"])
      await db.run(`ALTER TABLE sessions DROP COLUMN ${column}`);
    for (const column of [
      "outcome",
      "actor_name",
      "actor_kind",
      "target",
      "status",
      "reason",
    ])
      await db.run(`ALTER TABLE audit DROP COLUMN ${column}`);
    // Replay only the migrations whose schema this fixture removed.
    await db.run("DELETE FROM schema_migrations WHERE version IN (5,6,7,10)");
    await db.run(
      "INSERT INTO users(id,username,password,first_name,last_name,birthdate,email) VALUES(1,'legacy','hash','Old','User','','old@example.com')",
    );
    const now = Date.now();
    for (const [token, expiry] of [
      ["older", now + 10000],
      ["newer-a", now + 60000],
      ["newer-b", now + 60000],
      ["expired", now - 1],
    ] as const)
      await db.run(
        "INSERT INTO sessions(token,user_id,expires) VALUES(?,1,?)",
        token,
        expiry,
      );
    await db.run(
      "INSERT INTO audit(admin_id,action,created) VALUES(1,'Historical',?)",
      now,
    );
    await db.close();
    db = new Database({ url });
    await db.initialized();
    const session = await db.get<{
      token: string;
      id: string;
      created: number | null;
    }>("SELECT * FROM sessions");
    assert.equal(session!.token, "newer-b");
    assert.match(session!.id, /^[a-f0-9]{32}$/);
    assert.equal(session!.created, null);
    assert.deepEqual(
      await db.all(
        "SELECT session_id,location,created,ended FROM session_history",
      ),
      [{ session_id: session!.id, location: null, created: null, ended: null }],
    );
    assert.equal(
      (await db.get<{ outcome: string }>("SELECT outcome FROM audit"))!.outcome,
      "unknown",
    );
    await assert.rejects(
      db.run(
        "INSERT INTO sessions(token,user_id,expires) VALUES('extra',1,?)",
        now + 60000,
      ),
      /unique/i,
    );
    await db.close();
    db = new Database({ url });
    assert.deepEqual(await db.get("SELECT * FROM sessions"), session);
  },
);
