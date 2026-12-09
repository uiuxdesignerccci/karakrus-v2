import type { DatabaseSync } from "node:sqlite";
import { notificationSchema } from "./notifications.ts";
import { creditSchema } from "./credits.ts";
export function initializeSQLite(db: DatabaseSync) {
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL COLLATE NOCASE, password TEXT NOT NULL, first_name TEXT NOT NULL, last_name TEXT NOT NULL, birthdate TEXT NOT NULL, email TEXT UNIQUE NOT NULL COLLATE NOCASE, verified INTEGER DEFAULT 0, role TEXT DEFAULT 'player', balance INTEGER DEFAULT 100000);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER REFERENCES users(id), expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS otps(user_id INTEGER PRIMARY KEY REFERENCES users(id), code TEXT NOT NULL, expires INTEGER NOT NULL, attempts INTEGER DEFAULT 0, sent INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS password_recoveries(user_id INTEGER PRIMARY KEY REFERENCES users(id), password TEXT NOT NULL, expires INTEGER NOT NULL, sent INTEGER NOT NULL, reset_token TEXT UNIQUE);
CREATE TABLE IF NOT EXISTS rooms(id INTEGER PRIMARY KEY, name TEXT NOT NULL, subtitle TEXT NOT NULL, duration INTEGER NOT NULL, min_bet INTEGER NOT NULL, max_bet INTEGER NOT NULL, stream_url TEXT DEFAULT '', status TEXT DEFAULT 'waiting', final INTEGER DEFAULT 0, round_number INTEGER DEFAULT 0, closes_at INTEGER, result TEXT, pool_kara INTEGER DEFAULT 0, pool_krus INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS bets(id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id), room_id INTEGER REFERENCES rooms(id), round_number INTEGER, side TEXT NOT NULL, amount INTEGER NOT NULL, payout INTEGER DEFAULT 0, settled INTEGER DEFAULT 0, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS rounds(id INTEGER PRIMARY KEY, room_id INTEGER REFERENCES rooms(id), round_number INTEGER, result TEXT, pool INTEGER, fee INTEGER, created INTEGER, UNIQUE(room_id, round_number));
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, admin_id INTEGER, room_id INTEGER, action TEXT, created INTEGER);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);`);
  db.exec(`CREATE TABLE IF NOT EXISTS room_presence(
    room_id INTEGER NOT NULL REFERENCES rooms(id), user_id INTEGER NOT NULL REFERENCES users(id),
    client_id TEXT NOT NULL, session_id TEXT NOT NULL, expires INTEGER NOT NULL,
    PRIMARY KEY(room_id,user_id,client_id)
  ); CREATE INDEX IF NOT EXISTS room_presence_expires ON room_presence(expires);`);
  if (
    !(db.prepare("PRAGMA table_info(otps)").all() as { name: string }[]).some(
      (column) => column.name === "purpose",
    )
  )
    db.exec(
      "ALTER TABLE otps ADD COLUMN purpose TEXT NOT NULL DEFAULT 'verify'",
    );
  // Additive, idempotent upgrade: preserve previously configured video URLs.
  const roomColumns = new Set(
    (db.prepare("PRAGMA table_info(rooms)").all() as { name: string }[]).map(
      (column) => column.name,
    ),
  );
  for (const [name, definition] of [
    ["min_players", "INTEGER NOT NULL DEFAULT 2"],
    ["game_mode", "TEXT NOT NULL DEFAULT 'live'"],
    ["auto_toss_delay", "INTEGER NOT NULL DEFAULT 30"],
    ["auto_toss", "INTEGER NOT NULL DEFAULT 0"],
    ["coin_faces", "TEXT"],
    ["toss_started_at", "INTEGER"],
    ["toss_reveals_at", "INTEGER"],
    ["next_round_at", "INTEGER"],
  ])
    if (!roomColumns.has(name!))
      db.exec(`ALTER TABLE rooms ADD COLUMN ${name} ${definition}`);
  if (
    !(db.prepare("PRAGMA table_info(rounds)").all() as { name: string }[]).some(
      (column) => column.name === "coin_faces",
    )
  )
    db.exec("ALTER TABLE rounds ADD COLUMN coin_faces TEXT");
  if (!roomColumns.has("coin_detection_mode"))
    db.exec(
      "ALTER TABLE rooms ADD COLUMN coin_detection_mode TEXT NOT NULL DEFAULT 'off'",
    );
  if (!roomColumns.has("coin_detection_roi"))
    db.exec(
      "ALTER TABLE rooms ADD COLUMN coin_detection_roi TEXT NOT NULL DEFAULT '[0,0,1,1]'",
    );
  db.exec(`CREATE TABLE IF NOT EXISTS coin_detection_attempts(
    id TEXT PRIMARY KEY, room_id INTEGER NOT NULL REFERENCES rooms(id),
    round_number INTEGER NOT NULL, status TEXT NOT NULL, message TEXT NOT NULL DEFAULT '',
    evidence TEXT, snapshot TEXT, settle_at INTEGER, created INTEGER NOT NULL,
    owner TEXT NOT NULL, lease_until INTEGER NOT NULL, source_url TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS coin_attempt_room ON coin_detection_attempts(room_id,round_number,created);`);
  if (!roomColumns.has("stream_provider")) {
    db.exec(
      "ALTER TABLE rooms ADD COLUMN stream_provider TEXT NOT NULL DEFAULT 'off'",
    );
  }
  db.exec(
    "UPDATE rooms SET stream_provider='off' WHERE stream_provider IN ('youtube','legacy')",
  );
  for (const column of ["youtube_video_id", "srs_whep_url"])
    if (!roomColumns.has(column))
      db.exec(
        `ALTER TABLE rooms ADD COLUMN ${column} TEXT NOT NULL DEFAULT ''`,
      );
  if (!roomColumns.has("staff_stream_provider"))
    db.exec(
      "ALTER TABLE rooms ADD COLUMN staff_stream_provider TEXT NOT NULL DEFAULT 'off'",
    );
  if (!roomColumns.has("staff_srs_whep_url"))
    db.exec(
      "ALTER TABLE rooms ADD COLUMN staff_srs_whep_url TEXT NOT NULL DEFAULT ''",
    );
  // Additive, idempotent upgrade for databases created before VIP rooms.
  if (
    !(db.prepare("PRAGMA table_info(rooms)").all() as { name: string }[]).some(
      (column) => column.name === "visibility",
    )
  )
    db.exec(
      "ALTER TABLE rooms ADD COLUMN visibility TEXT NOT NULL DEFAULT 'public'",
    );
  db.exec(`
CREATE TABLE IF NOT EXISTS room_invitations(room_id INTEGER REFERENCES rooms(id), user_id INTEGER REFERENCES users(id), status TEXT NOT NULL, revoke_round INTEGER, PRIMARY KEY(room_id,user_id));
CREATE TABLE IF NOT EXISTS room_messages(id INTEGER PRIMARY KEY AUTOINCREMENT, room_id INTEGER NOT NULL REFERENCES rooms(id), user_id INTEGER NOT NULL REFERENCES users(id), text TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS room_reactions(message_id INTEGER NOT NULL REFERENCES room_messages(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id), emoji TEXT NOT NULL, PRIMARY KEY(message_id,user_id));
CREATE INDEX IF NOT EXISTS room_messages_room ON room_messages(room_id,id);
CREATE TABLE IF NOT EXISTS room_mutes(room_id INTEGER REFERENCES rooms(id), user_id INTEGER REFERENCES users(id), PRIMARY KEY(room_id,user_id));
`);
  db.exec(`CREATE TABLE IF NOT EXISTS staff_roles(id INTEGER PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE UNIQUE);
CREATE TABLE IF NOT EXISTS role_permissions(role_id INTEGER NOT NULL REFERENCES staff_roles(id) ON DELETE CASCADE, permission TEXT NOT NULL, PRIMARY KEY(role_id,permission));`);
  const userColumns = new Set(
    (db.prepare("PRAGMA table_info(users)").all() as { name: string }[]).map(
      (column) => column.name,
    ),
  );
  for (const [name, definition] of [
    ["active", "INTEGER NOT NULL DEFAULT 1"],
    ["is_super_admin", "INTEGER NOT NULL DEFAULT 0"],
    ["staff_role_id", "INTEGER REFERENCES staff_roles(id)"],
  ])
    if (!userColumns.has(name!))
      db.exec(`ALTER TABLE users ADD COLUMN ${name} ${definition}`);
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS users_super_admin ON users(is_super_admin) WHERE is_super_admin=1;
CREATE TABLE IF NOT EXISTS staff_rooms(user_id INTEGER NOT NULL REFERENCES users(id), room_id INTEGER NOT NULL REFERENCES rooms(id), PRIMARY KEY(user_id,room_id));`);
  const sessionColumns = new Set(
    (db.prepare("PRAGMA table_info(sessions)").all() as { name: string }[]).map(
      (column) => column.name,
    ),
  );
  for (const [name, definition] of [
    ["id", "TEXT"],
    ["device", "TEXT"],
    ["created", "INTEGER"],
    ["last_seen", "INTEGER"],
  ])
    if (!sessionColumns.has(name!))
      db.exec(`ALTER TABLE sessions ADD COLUMN ${name} ${definition}`);
  db.exec(`DELETE FROM sessions WHERE expires<=${Date.now()} OR EXISTS (
    SELECT 1 FROM sessions newer WHERE newer.user_id=sessions.user_id
    AND (newer.expires>sessions.expires OR (newer.expires=sessions.expires AND newer.token>sessions.token))
  );
  UPDATE sessions SET id=lower(hex(randomblob(16))) WHERE id IS NULL;
  CREATE UNIQUE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
  CREATE UNIQUE INDEX IF NOT EXISTS sessions_id ON sessions(id);`);
  const auditColumns = new Set(
    (db.prepare("PRAGMA table_info(audit)").all() as { name: string }[]).map(
      (column) => column.name,
    ),
  );
  for (const [name, definition] of [
    ["outcome", "TEXT NOT NULL DEFAULT 'unknown'"],
    ["actor_name", "TEXT"],
    ["actor_kind", "TEXT NOT NULL DEFAULT 'unknown'"],
    ["target", "TEXT"],
    ["status", "INTEGER"],
    ["reason", "TEXT"],
  ])
    if (!auditColumns.has(name!))
      db.exec(`ALTER TABLE audit ADD COLUMN ${name} ${definition}`);
  if (!sessionColumns.has("location"))
    db.exec("ALTER TABLE sessions ADD COLUMN location TEXT");
  db.exec(`CREATE TABLE IF NOT EXISTS session_history(
    id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL UNIQUE,
    user_id INTEGER NOT NULL REFERENCES users(id), device TEXT, location TEXT,
    created INTEGER, last_seen INTEGER, expires INTEGER NOT NULL, ended INTEGER, end_reason TEXT
  );
  CREATE INDEX IF NOT EXISTS session_history_user ON session_history(user_id,id);
  INSERT INTO session_history(session_id,user_id,device,location,created,last_seen,expires)
  SELECT id,user_id,device,location,created,last_seen,expires FROM sessions WHERE id IS NOT NULL AND user_id IS NOT NULL
  ON CONFLICT(session_id) DO NOTHING;`);
  db.exec(`CREATE INDEX IF NOT EXISTS bets_user_created ON bets(user_id,created);
    CREATE INDEX IF NOT EXISTS audit_target_created ON audit(target,created);`);
  db.exec(notificationSchema(false));
  db.exec(creditSchema(false));
}
