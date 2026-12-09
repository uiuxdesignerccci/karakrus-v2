import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import pg from "pg";
import { initializeSQLite } from "../../server/database/sqlite.ts";
import { initializePostgres } from "../../server/database/postgres.ts";
import { postgresDatabase } from "../helpers/postgres.ts";

const insert = `INSERT INTO rooms(id,name,subtitle,duration,min_bet,max_bet,stream_provider,srs_whep_url,stream_url,youtube_video_id,staff_stream_provider,staff_srs_whep_url)
VALUES (1,'YouTube','',30,100,1000,'youtube','https://example.com/main','https://example.com/old.mp4','abcdefghijk','srs','https://example.com/staff'),
(2,'Legacy','',30,100,1000,'legacy','','https://example.com/old.m3u8','','off',''),
(3,'Live','',30,100,1000,'srs','https://example.com/live','','','off','');`;
function check(rows: Record<string, unknown>[]) {
  assert.deepEqual(
    rows.map((row) => row.stream_provider),
    ["off", "off", "srs"],
  );
  assert.equal(rows[0]!.srs_whep_url, "https://example.com/main");
  assert.equal(rows[0]!.stream_url, "https://example.com/old.mp4");
  assert.equal(rows[0]!.youtube_video_id, "abcdefghijk");
  assert.equal(rows[0]!.staff_stream_provider, "srs");
  assert.equal(rows[0]!.staff_srs_whep_url, "https://example.com/staff");
  assert.equal(rows[2]!.srs_whep_url, "https://example.com/live");
}

test("SQLite disables removed video providers and preserves live settings on repeated startup", () => {
  const db = new DatabaseSync(":memory:");
  try {
    initializeSQLite(db);
    db.exec(insert);
    for (let i = 0; i < 2; i++) {
      initializeSQLite(db);
      check(db.prepare("SELECT * FROM rooms ORDER BY id").all());
    }
  } finally {
    db.close();
  }
});

test(
  "PostgreSQL upgrades removed video providers once and preserves live settings",
  { skip: !process.env.TEST_DATABASE_URL },
  async (t) => {
    const url = await postgresDatabase(t);
    const pool = new pg.Pool({ connectionString: url });
    const client = await pool.connect();
    try {
      await initializePostgres(client);
      await client.query(insert);
      // Simulate the previous schema version before the live-only upgrade.
      await client.query("DELETE FROM schema_migrations WHERE version=2");
      for (let i = 0; i < 2; i++) {
        await initializePostgres(client);
        check((await client.query("SELECT * FROM rooms ORDER BY id")).rows);
      }
    } finally {
      client.release();
      await pool.end();
    }
  },
);
