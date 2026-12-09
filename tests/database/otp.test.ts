import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { initializeSQLite } from "../../server/database/sqlite.ts";

test("legacy SQLite OTPs gain a verification purpose without losing codes", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(`CREATE TABLE users(id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL COLLATE NOCASE, password TEXT NOT NULL, first_name TEXT NOT NULL, last_name TEXT NOT NULL, birthdate TEXT NOT NULL, email TEXT UNIQUE NOT NULL COLLATE NOCASE, verified INTEGER DEFAULT 0, role TEXT DEFAULT 'player', balance INTEGER DEFAULT 100000);
      CREATE TABLE otps(user_id INTEGER PRIMARY KEY REFERENCES users(id), code TEXT NOT NULL, expires INTEGER NOT NULL, attempts INTEGER DEFAULT 0, sent INTEGER NOT NULL);
      INSERT INTO users VALUES(1,'old-handle','password-hash','Old','Player','1990-01-01','old@example.com',0,'player',12345);
      INSERT INTO otps VALUES(1,'preserved-hash',4102444800000,2,1700000000000);`);
    initializeSQLite(db);
    initializeSQLite(db);
    assert.deepEqual(
      { ...db.prepare("SELECT * FROM otps").get() },
      {
        user_id: 1,
        code: "preserved-hash",
        expires: 4102444800000,
        attempts: 2,
        sent: 1700000000000,
        purpose: "verify",
      },
    );
    assert.equal(db.prepare("SELECT balance FROM users").get()!.balance, 12345);
  } finally {
    db.close();
  }
});
