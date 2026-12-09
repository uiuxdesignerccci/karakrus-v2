import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { initializeSQLite } from "../../server/database/sqlite.ts";
import { Database } from "../../server/database/index.ts";
import { postgresDatabase } from "../helpers/postgres.ts";

test("SQLite upgrades live rooms and preserves algorithm state on repeated initialization", () => {
  const db = new DatabaseSync(":memory:");
  try {
    initializeSQLite(db);
    db.exec(
      "INSERT INTO rooms(id,name,subtitle,duration,min_bet,max_bet) VALUES(1,'Existing','',30,100,1000)",
    );
    for (const column of [
      "game_mode",
      "auto_toss_delay",
      "auto_toss",
      "coin_faces",
      "toss_started_at",
      "toss_reveals_at",
      "next_round_at",
    ])
      db.exec(`ALTER TABLE rooms DROP COLUMN ${column}`);
    db.exec("ALTER TABLE rounds DROP COLUMN coin_faces");
    initializeSQLite(db);
    const live = db.prepare("SELECT * FROM rooms").get()!;
    assert.equal(live.game_mode, "live");
    assert.equal(live.auto_toss, 0);
    assert.equal(live.auto_toss_delay, 30);
    assert.equal(live.coin_faces, null);
    db.exec(
      `UPDATE rooms SET game_mode='algorithm',auto_toss=1,coin_faces='["kara","krus","kara"]',toss_started_at=100,toss_reveals_at=3100,next_round_at=4000`,
    );
    const saved = db.prepare("SELECT * FROM rooms").get();
    initializeSQLite(db);
    assert.deepEqual(db.prepare("SELECT * FROM rooms").get(), saved);
  } finally {
    db.close();
  }
});

test(
  "PostgreSQL initializes algorithm defaults and preserves saved coin faces",
  {
    skip: !process.env.TEST_DATABASE_URL,
  },
  async (t) => {
    let db: Database;
    const url = await postgresDatabase(t, async () => db?.close());
    db = new Database({ url });
    await db.run(
      "INSERT INTO rooms(id,name,subtitle,duration,min_bet,max_bet) VALUES(1,'Existing','',30,100,1000)",
    );
    const live = (await db.get<any>("SELECT * FROM rooms"))!;
    assert.equal(live.game_mode, "live");
    assert.equal(live.auto_toss_delay, 30);
    assert.equal(live.auto_toss, 0);
    await db.run(
      "UPDATE rooms SET game_mode='algorithm',auto_toss=1,coin_faces=?,toss_reveals_at=? WHERE id=1",
      '["kara","krus","kara"]',
      3100,
    );
    const saved = await db.get("SELECT * FROM rooms");
    await db.close();
    db = new Database({ url });
    assert.deepEqual(await db.get("SELECT * FROM rooms"), saved);
  },
);
