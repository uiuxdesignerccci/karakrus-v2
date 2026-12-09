import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { initializeSQLite } from "../../server/database/sqlite.ts";
import { Database } from "../../server/database/index.ts";
import { postgresDatabase } from "../helpers/postgres.ts";

function check(room: Record<string, unknown>) {
  assert.equal(room.coin_detection_mode, "off");
  assert.equal(room.coin_detection_roi, "[0,0,1,1]");
}
test("SQLite upgrades detection settings without enabling old rooms and preserves attempts on restart", () => {
  const db = new DatabaseSync(":memory:");
  try {
    initializeSQLite(db);
    db.exec(
      "INSERT INTO rooms(id,name,subtitle,duration,min_bet,max_bet) VALUES(1,'Old','',30,100,1000); DROP TABLE coin_detection_attempts; ALTER TABLE rooms DROP COLUMN coin_detection_mode; ALTER TABLE rooms DROP COLUMN coin_detection_roi;",
    );
    initializeSQLite(db);
    check(db.prepare("SELECT * FROM rooms").get()!);
    db.exec(
      "UPDATE rooms SET coin_detection_mode='staff'; INSERT INTO coin_detection_attempts(id,room_id,round_number,status,created,owner,lease_until,source_url) VALUES('saved',1,1,'stopped',1,'old',0,'https://camera.example.com');",
    );
    initializeSQLite(db);
    assert.equal(
      db.prepare("SELECT coin_detection_mode FROM rooms").get()!
        .coin_detection_mode,
      "staff",
    );
    assert.equal(
      db.prepare("SELECT id FROM coin_detection_attempts").get()!.id,
      "saved",
    );
  } finally {
    db.close();
  }
});
test(
  "PostgreSQL detection settings and evidence survive repeated initialization",
  { skip: !process.env.TEST_DATABASE_URL },
  async (t) => {
    let db: Database;
    const url = await postgresDatabase(t, async () => {
      await db?.close();
    });
    db = new Database({ url });
    await db.initialized();
    await db.run(
      "INSERT INTO rooms(id,name,subtitle,duration,min_bet,max_bet) VALUES(1,'Old','',30,100,1000)",
    );
    check((await db.get<Record<string, unknown>>("SELECT * FROM rooms"))!);
    await db.run(
      "INSERT INTO coin_detection_attempts(id,room_id,round_number,status,created,owner,lease_until,source_url,evidence) VALUES('saved',1,1,'stopped',1,'old',0,'https://camera.example.com','{}')",
    );
    await db.close();
    db = new Database({ url });
    await db.initialized();
    assert.equal(
      (await db.get<{ evidence: string }>(
        "SELECT evidence FROM coin_detection_attempts",
      ))!.evidence,
      "{}",
    );
  },
);
