import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import type { Database } from "../../server/database/index.ts";

/** Establish joined-player fixtures for existing gameplay tests that do not open browser tabs. */
export async function seedJoinedPlayers(
  db: Database | DatabaseSync,
  roomId?: number,
) {
  const run = (sql: string, ...args: SQLInputValue[]) =>
    "prepare" in db ? db.prepare(sql).run(...args) : db.run(sql, ...args);
  const now = Date.now();
  await run(
    `INSERT INTO sessions(token,user_id,id,expires)
    SELECT 'presence-fixture-token-' || id,id,'presence-fixture-session-' || id,?
    FROM users WHERE role='player' AND active=1 AND verified=1
    AND NOT EXISTS(SELECT 1 FROM sessions s WHERE s.user_id=users.id)`,
    now + 86400000,
  );
  await run(
    `INSERT INTO room_presence(room_id,user_id,client_id,session_id,expires)
    SELECT r.id,u.id,?,s.id,? FROM rooms r CROSS JOIN users u JOIN sessions s ON s.user_id=u.id
    WHERE u.role='player' AND u.active=1 AND s.expires>? ${roomId ? "AND r.id=?" : ""}
    ON CONFLICT(room_id,user_id,client_id) DO UPDATE SET expires=excluded.expires`,
    "00000000-0000-4000-8000-000000000001",
    now + 86400000,
    now,
    ...(roomId ? [roomId] : []),
  );
}
