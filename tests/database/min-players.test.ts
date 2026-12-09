import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { initializeSQLite } from "../../server/database/sqlite.ts";
import { Database } from "../../server/database/index.ts";
import { postgresDatabase } from "../helpers/postgres.ts";

test("SQLite upgrades the player minimum without altering existing rounds", () => {
  const db = new DatabaseSync(":memory:");
  try {
    initializeSQLite(db);
    db.exec(
      "INSERT INTO rooms(id,name,subtitle,duration,min_bet,max_bet,status,round_number,pool_kara) VALUES(1,'Saved','',30,100,1000,'betting',3,450)",
    );
    db.exec(
      "ALTER TABLE rooms DROP COLUMN min_players; DROP TABLE room_presence",
    );
    initializeSQLite(db);
    const row = db.prepare("SELECT * FROM rooms").get()!;
    assert.equal(row.min_players, 2);
    assert.equal(row.status, "betting");
    assert.equal(row.round_number, 3);
    assert.equal(row.pool_kara, 450);
    db.exec(
      "UPDATE rooms SET min_players=7,status='waiting_players',closes_at=NULL",
    );
    const saved = db.prepare("SELECT * FROM rooms").get();
    initializeSQLite(db);
    assert.deepEqual(db.prepare("SELECT * FROM rooms").get(), saved);
  } finally {
    db.close();
  }
});

test(
  "PostgreSQL persists the player minimum and waiting round",
  { skip: !process.env.TEST_DATABASE_URL },
  async (t) => {
    let db: Database;
    const url = await postgresDatabase(t, async () => db?.close());
    db = new Database({ url });
    await db.run(
      "INSERT INTO rooms(id,name,subtitle,duration,min_bet,max_bet) VALUES(1,'Saved','',30,100,1000)",
    );
    assert.equal(
      (await db.get<{ min_players: number }>("SELECT min_players FROM rooms"))!
        .min_players,
      2,
    );
    await db.run(
      "UPDATE rooms SET min_players=7,status='waiting_players',round_number=3,pool_kara=450",
    );
    const saved = await db.get("SELECT * FROM rooms");
    await db.close();
    db = new Database({ url });
    assert.deepEqual(await db.get("SELECT * FROM rooms"), saved);
  },
);
