import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { hash, digest } from "../../server/utils/security.ts";
import { initializeSQLite } from "../../server/database/sqlite.ts";
import { importSQLite } from "../../server/database/import-sqlite.ts";
import { Database } from "../../server/database/index.ts";
import { startTestServer } from "../helpers/server.ts";
import { postgresDatabase } from "../helpers/postgres.ts";

function legacyUsers(db: DatabaseSync, username = "admin") {
  db.exec(
    "CREATE TABLE users(id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL COLLATE NOCASE, password TEXT NOT NULL, first_name TEXT NOT NULL, last_name TEXT NOT NULL, birthdate TEXT NOT NULL, email TEXT UNIQUE NOT NULL COLLATE NOCASE, verified INTEGER DEFAULT 0, role TEXT DEFAULT 'player', balance INTEGER DEFAULT 100000)",
  );
  db.prepare(
    "INSERT INTO users VALUES(5,?,?,'Original','Owner','1980-01-01','original@example.com',1,'admin',4321)",
  ).run(username, hash("preserved-password"));
}

test("RBAC upgrade promotes configured legacy admin and preserves credentials, sessions and other admins", async () => {
  const dir = mkdtempSync(join(tmpdir(), "kara-rbac-upgrade-"));
  const db = new DatabaseSync(join(dir, "game.sqlite"));
  legacyUsers(db);
  db.exec(
    "INSERT INTO users SELECT 6,'another_admin',password,'Another','Admin',birthdate,'another@example.com',1,'admin',8765 FROM users WHERE id=5",
  );
  db.exec(
    "CREATE TABLE sessions(token TEXT PRIMARY KEY,user_id INTEGER REFERENCES users(id),expires INTEGER NOT NULL)",
  );
  db.prepare("INSERT INTO sessions VALUES(?,5,?)").run(
    digest("legacy-admin-token"),
    Date.now() + 86400000,
  );
  const before = db
    .prepare("SELECT password,email,balance FROM users WHERE id=5")
    .get();
  db.close();
  const server = await startTestServer(dir);
  try {
    const response = await fetch(server.url + "/api/me", {
      headers: {
        "X-KK-Portal": "admin",
        cookie: "kk_admin_session=legacy-admin-token",
      },
    });
    const owner = (await response.json()).user;
    assert.equal(owner.id, 5);
    assert.equal(owner.isSuperAdmin, true);
    assert.equal(owner.email, "original@example.com");
    const read = new DatabaseSync(join(dir, "game.sqlite"));
    assert.deepEqual(
      read.prepare("SELECT password,email,balance FROM users WHERE id=5").get(),
      before,
    );
    const other = read
      .prepare(
        "SELECT is_super_admin,staff_role_id,balance FROM users WHERE id=6",
      )
      .get()!;
    assert.equal(other.is_super_admin, 0);
    assert.ok(other.staff_role_id);
    assert.equal(other.balance, 8765);
    assert.equal(
      read.prepare("SELECT COUNT(*) n FROM staff_rooms WHERE user_id=6").get()!
        .n,
      0,
    );
    read.close();
    const login = await fetch(server.url + "/api/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-KK-Portal": "admin",
        cookie: "kk_admin_session=legacy-admin-token",
      },
      body: JSON.stringify({
        email: "original@example.com",
        password: "preserved-password",
      }),
    });
    assert.equal(login.status, 200);
  } finally {
    await server.stop();
  }
});

test("RBAC upgrade refuses to select an arbitrary legacy Super Admin", async () => {
  const dir = mkdtempSync(join(tmpdir(), "kara-rbac-mismatch-"));
  const db = new DatabaseSync(join(dir, "game.sqlite"));
  legacyUsers(db, "different_admin");
  db.close();
  await assert.rejects(
    startTestServer(dir),
    /Set ADMIN_USERNAME to the existing admin/,
  );
  rmSync(dir, { recursive: true, force: true });
});

test(
  "SQLite import preserves RBAC roles, permissions, protected account, room assignments and role sequences",
  { skip: !process.env.TEST_DATABASE_URL },
  async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "kara-rbac-import-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const source = join(dir, "game.sqlite");
    const sqlite = new DatabaseSync(source);
    initializeSQLite(sqlite);
    sqlite.exec(
      "INSERT INTO staff_roles VALUES(7,'Night crew'); INSERT INTO role_permissions VALUES(7,'rooms.view'),(7,'chat.view');",
    );
    const password = hash("Orbit23!Delta");
    sqlite
      .prepare(
        "INSERT INTO users(id,username,password,first_name,last_name,birthdate,email,verified,role,is_super_admin,balance) VALUES(10,'admin',?,'Room','Host','','owner@example.com',1,'admin',1,0)",
      )
      .run(password);
    sqlite
      .prepare(
        "INSERT INTO users(id,username,password,first_name,last_name,birthdate,email,verified,role,staff_role_id,balance) VALUES(20,'staff_preserved',?,'Nina','Reyes','','night@example.com',1,'admin',7,0)",
      )
      .run(password);
    sqlite.exec(
      "INSERT INTO rooms(id,name,subtitle,duration,min_bet,max_bet) VALUES(5,'Night room','',30,100,1000); INSERT INTO staff_rooms VALUES(20,5)",
    );
    sqlite.close();
    let server: Awaited<ReturnType<typeof startTestServer>> | undefined;
    let db: Database | undefined;
    const url = await postgresDatabase(t, async () => {
      await server?.stop();
      await db?.close();
    });
    const counts = await importSQLite(source, url);
    assert.equal(counts.staff_roles, 1);
    assert.equal(counts.role_permissions, 2);
    assert.equal(counts.staff_rooms, 1);
    db = new Database({ url });
    assert.equal(
      (await db.get<{ id: number }>(
        "INSERT INTO staff_roles(name) VALUES('Next role') RETURNING id",
      ))!.id,
      8,
    );
    server = await startTestServer(undefined, url);
    const response = await fetch(server.url + "/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-KK-Portal": "admin" },
      body: JSON.stringify({
        email: "night@example.com",
        password: "Orbit23!Delta",
      }),
    });
    assert.equal(response.status, 200);
    const user = (await response.json()).user;
    assert.deepEqual(user.roomIds, [5]);
    assert.equal(user.staffRole.name, "Night crew");
    assert.equal(user.isSuperAdmin, false);
    assert.deepEqual(user.permissions.sort(), ["chat.view", "rooms.view"]);
    assert.equal(
      (await db.get<{ n: number }>(
        "SELECT COUNT(*) n FROM users WHERE is_super_admin=1",
      ))!.n,
      1,
    );
  },
);
