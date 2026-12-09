import { deleteCookie, getQuery, type H3Event } from "h3";
import type {
  ActiveSession,
  SessionEndReason,
  SessionHistoryEntry,
} from "../../shared/types/game";
import { all, get, getForUpdate, run, transaction } from "./db";
import { digest } from "./security";
import { fail } from "./errors";
import { writeAudit } from "./audit";
import { broadcast } from "./events";

export interface SessionRecord {
  token: string;
  user_id: number;
  id: string;
  device: string | null;
  created: number | null;
  last_seen: number | null;
  expires: number;
  location: string | null;
}
export function safeSession(
  record: SessionRecord,
  event: H3Event,
): ActiveSession {
  return {
    id: record.id,
    device: record.device,
    created: record.created,
    last_seen: record.last_seen,
    expires: record.expires,
    location: record.location,
    current:
      !!event.context.sessionToken &&
      record.token === digest(event.context.sessionToken),
  };
}
export async function listSessions(event: H3Event, userId: number) {
  return {
    sessions: (
      await all<SessionRecord>(
        "SELECT * FROM sessions WHERE user_id=? AND expires>? ORDER BY expires DESC",
        userId,
        Date.now(),
      )
    ).map((record) => safeSession(record, event)),
  };
}
export async function revokeSession(
  event: H3Event,
  userId: number,
  id: string,
) {
  if (!/^[a-f0-9-]{32,36}$/.test(id)) fail("Session not found.", 404);
  const current = await transaction(async () => {
    const user = await getForUpdate<{ role: string }>(
      "SELECT role FROM users WHERE id=?",
      userId,
    );
    if (!user) fail("Account not found.", 404);
    const records = await all<SessionRecord>(
      "SELECT * FROM sessions WHERE user_id=? AND id=?",
      userId,
      id,
    );
    const record = records[0];
    if (!record) fail("Session not found.", 404);
    await endUserSessions(userId, "revoked", record.token);
    if (event.context.user!.role === "admin")
      await writeAudit(
        event.context.user!.id,
        null,
        user.role === "player" ? "Ended player session" : "Ended staff session",
        {
          target: `${user.role === "player" ? "Player" : "Staff"} #${userId}`,
        },
      );
    return safeSession(record, event).current;
  });
  if (current) deleteCookie(event, event.context.sessionName, { path: "/" });
  broadcast();
  return { ok: true, current };
}

// Call inside the caller's transaction; history and credential removal commit together.
export async function endUserSessions(
  userId: number,
  reason: SessionEndReason,
  token?: string,
  expiredOnly = false,
) {
  const now = Date.now();
  const records = await all<SessionRecord>(
    `SELECT * FROM sessions WHERE user_id=? ${token ? "AND token=?" : ""} ${expiredOnly ? "AND expires<=?" : ""}`,
    userId,
    ...(token ? [token] : []),
    ...(expiredOnly ? [now] : []),
  );
  for (const record of records) {
    const expired = record.expires <= now;
    await run(
      `INSERT INTO session_history(session_id,user_id,device,location,created,last_seen,expires,ended,end_reason) VALUES(?,?,?,?,?,?,?,?,?)
      ON CONFLICT(session_id) DO UPDATE SET last_seen=excluded.last_seen,expires=excluded.expires,ended=excluded.ended,end_reason=excluded.end_reason`,
      record.id,
      record.user_id,
      record.device,
      record.location,
      record.created,
      record.last_seen,
      record.expires,
      expired ? record.expires : now,
      expired ? "expired" : reason,
    );
    await run("DELETE FROM sessions WHERE token=?", record.token);
  }
}
export async function expireSessions() {
  const expired = await all<{ user_id: number }>(
    "SELECT DISTINCT user_id FROM sessions WHERE expires<=?",
    Date.now(),
  );
  if (!expired.length) return;
  await transaction(async () => {
    for (const record of expired)
      await endUserSessions(record.user_id, "expired", undefined, true);
  });
}
export async function sessionHistory(event: H3Event, userId?: number) {
  const query = getQuery(event);
  const now = Date.now();
  const activeCondition =
    "h.ended IS NULL AND h.expires>? AND EXISTS(SELECT 1 FROM sessions s WHERE s.id=h.session_id AND s.expires>?)";
  const before = query.before;
  if (
    before !== undefined &&
    (typeof before !== "string" ||
      !/^[1-9]\d*$/.test(before) ||
      !Number.isSafeInteger(Number(before)))
  )
    fail("Choose a valid history cursor.");
  const conditions: string[] = [];
  const values: (string | number)[] = [];
  if (userId !== undefined) {
    conditions.push("h.user_id=?");
    values.push(userId);
  } else {
    if (!event.context.user?.isSuperAdmin)
      fail("Super Admin access required.", 403);
    if (
      query.role !== undefined &&
      !["admin", "player"].includes(String(query.role))
    )
      fail("Choose admins or players.");
    if (query.role) {
      conditions.push("u.role=?");
      values.push(String(query.role));
    }
    if (query.player_id !== undefined && query.staff_id !== undefined)
      fail("Choose a player or a staff/admin account.");
    for (const [key, role] of [
      ["player_id", "player"],
      ["staff_id", "admin"],
    ] as const) {
      const value = query[key];
      if (value === undefined) continue;
      if (
        typeof value !== "string" ||
        !/^[1-9]\d*$/.test(value) ||
        !Number.isSafeInteger(Number(value))
      )
        fail("Choose a valid account.");
      if (query.role && query.role !== role)
        fail("The selected account must match the account type.");
      conditions.push("h.user_id=? AND u.role=?");
      values.push(Number(value), role);
    }
    if (query.signed_in !== undefined) {
      const date = query.signed_in;
      const start =
        typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date)
          ? Date.parse(`${date}T00:00:00+08:00`)
          : NaN;
      if (
        !Number.isFinite(start) ||
        new Date(start + 8 * 3600000).toISOString().slice(0, 10) !== date
      )
        fail("Choose a valid signed-in date.");
      conditions.push("h.created>=? AND h.created<?");
      values.push(start, start + 86400000);
    }
    if (
      query.active !== undefined &&
      query.active !== "true" &&
      query.active !== "false"
    )
      fail("Choose a valid active-session filter.");
    if (query.active === "true") {
      conditions.push(activeCondition);
      values.push(now, now);
    }
    if (
      query.search !== undefined &&
      (typeof query.search !== "string" || query.search.length > 100)
    )
      fail("Use at most 100 characters to search accounts.");
    if (query.search) {
      conditions.push(
        "lower(u.first_name || ' ' || u.last_name || ' ' || u.email) LIKE ?",
      );
      values.push(`%${String(query.search).trim().toLowerCase()}%`);
    }
  }
  if (before !== undefined) {
    conditions.push("h.id<?");
    values.push(Number(before));
  }
  const records = await all<Omit<SessionHistoryEntry, "current">>(
    `SELECT h.session_id id,h.id history_id,h.user_id,h.device,h.location,h.created,h.last_seen,h.expires,h.ended,h.end_reason,CASE WHEN ${activeCondition} THEN 1 ELSE 0 END active,u.email,u.first_name || ' ' || u.last_name name,u.role
    FROM session_history h JOIN users u ON u.id=h.user_id ${conditions.length ? "WHERE " + conditions.join(" AND ") : ""} ORDER BY h.id DESC LIMIT 31`,
    now,
    now,
    ...values,
  );
  const current = event.context.sessionToken
    ? await get<{ id: string }>(
        "SELECT id FROM sessions WHERE token=? AND expires>?",
        digest(event.context.sessionToken),
        Date.now(),
      )
    : undefined;
  const history = records.slice(0, 30).map((record) => ({
    ...record,
    active: Boolean(record.active),
    ended:
      record.ended ?? (record.expires <= Date.now() ? record.expires : null),
    end_reason:
      record.end_reason ??
      (record.expires <= Date.now() ? ("expired" as const) : null),
    current: record.id === current?.id,
  }));
  return {
    history,
    nextCursor: records.length > 30 ? history.at(-1)!.history_id : null,
  };
}
