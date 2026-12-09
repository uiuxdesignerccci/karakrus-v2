import { getQuery, getRouterParam, setHeader, type H3Event } from "h3";
import type {
  ManagedPlayer,
  PlayerActivity,
  PlayerActivityPage,
  PlayerMetrics,
} from "../../shared/types/game";
import { all, get } from "./db";
import { fail } from "./errors";
import { requirePermission } from "./rbac";

const playerFields = `u.id,u.first_name,u.last_name,u.email,u.balance,u.verified,u.active,
  CASE WHEN u.active=1 AND EXISTS(SELECT 1 FROM sessions s WHERE s.user_id=u.id AND s.expires>?) THEN 1 ELSE 0 END signed_in`;
interface PlayerRow {
  id: number;
  first_name: string;
  last_name: string;
  email: string;
  balance: number;
  verified: number;
  active: number;
  signed_in: number;
}
function safePlayer(row: PlayerRow): ManagedPlayer {
  return {
    id: row.id,
    name: `${row.first_name} ${row.last_name}`,
    firstName: row.first_name,
    lastName: row.last_name,
    email: row.email,
    balance: row.balance,
    verified: row.verified === 1,
    active: row.active === 1,
    signedIn: row.signed_in === 1,
  };
}

export async function playerTarget(event: H3Event) {
  requirePermission(event, "players.view");
  setHeader(event, "Cache-Control", "private, no-store");
  const value = getRouterParam(event, "id") || "";
  const id = Number(value);
  if (
    !/^[1-9]\d*$/.test(value) ||
    !Number.isSafeInteger(id) ||
    !(await get("SELECT id FROM users WHERE id=? AND role='player'", id))
  )
    fail("Player not found.", 404);
  return id;
}

export async function playerProfile(id: number) {
  const row = await get<PlayerRow & { birthdate: string }>(
    `SELECT ${playerFields},u.birthdate FROM users u WHERE u.role='player' AND u.id=?`,
    Date.now(),
    id,
  );
  if (!row) fail("Player not found.", 404);
  return { player: { ...safePlayer(row), birthdate: row.birthdate } };
}

export async function playerDirectory(event: H3Event) {
  setHeader(event, "Cache-Control", "private, no-store");
  const query = getQuery(event);
  const status = query.status ?? "active",
    verified = query.verified ?? "all",
    signedIn = query.signed_in ?? "all";
  if (!["active", "blocked"].includes(String(status)))
    fail("Choose active or blocked players.");
  for (const value of [verified, signedIn])
    if (typeof value !== "string" || !["all", "true", "false"].includes(value))
      fail("Choose a valid player filter.");
  if (typeof status !== "string") fail("Choose a valid player status.");
  const search = query.search ?? "";
  if (typeof search !== "string" || search.length > 100)
    fail("Use at most 100 characters to search players.");
  const pageValue = query.page ?? "1";
  if (
    typeof pageValue !== "string" ||
    !/^[1-9]\d*$/.test(pageValue) ||
    !Number.isSafeInteger(Number(pageValue)) ||
    Number(pageValue) > Math.floor(Number.MAX_SAFE_INTEGER / 25)
  )
    fail("Choose a valid page.");
  const now = Date.now();
  const session =
    "u.active=1 AND EXISTS(SELECT 1 FROM sessions s WHERE s.user_id=u.id AND s.expires>?)";
  const conditions = ["u.role='player'", "u.active=?"];
  const values: (number | string)[] = [status === "active" ? 1 : 0];
  if (verified !== "all") {
    conditions.push("u.verified=?");
    values.push(verified === "true" ? 1 : 0);
  }
  if (signedIn !== "all") {
    conditions.push(`${signedIn === "false" ? "NOT" : ""} (${session})`);
    values.push(now);
  }
  if (search.trim()) {
    conditions.push(
      "lower(u.first_name || ' ' || u.last_name || ' ' || u.email) LIKE ? ESCAPE '\\'",
    );
    values.push(
      `%${search
        .trim()
        .toLowerCase()
        .replace(/[\\%_]/g, "\\$&")}%`,
    );
  }
  const where = conditions.join(" AND ");
  const total = (await get<{ n: number }>(
    `SELECT COUNT(*) n FROM users u WHERE ${where}`,
    ...values,
  ))!.n;
  const page = Math.min(Number(pageValue), Math.max(1, Math.ceil(total / 25)));
  const players = (
    await all<PlayerRow>(
      `SELECT ${playerFields} FROM users u WHERE ${where} ORDER BY u.id DESC LIMIT 25 OFFSET ?`,
      now,
      ...values,
      (page - 1) * 25,
    )
  ).map(safePlayer);
  const metrics = (await get<PlayerMetrics>(
    `SELECT COUNT(*) total,
    COALESCE(SUM(CASE WHEN u.active=1 THEN 1 ELSE 0 END),0) active,
    COALESCE(SUM(CASE WHEN u.active=0 THEN 1 ELSE 0 END),0) blocked,
    COALESCE(SUM(CASE WHEN ${session} THEN 1 ELSE 0 END),0) AS "signedIn"
    FROM users u WHERE u.role='player'`,
    now,
  ))!;
  return { players, total, page, metrics };
}

export async function playerActivities(
  event: H3Event,
  id: number,
): Promise<PlayerActivityPage> {
  const query = getQuery(event);
  const kind = query.kind ?? "all";
  if (
    typeof kind !== "string" ||
    !["all", "gameplay", "session", "account"].includes(kind)
  )
    fail("Choose a valid activity type.");
  const conditions: string[] = [],
    values: (number | string)[] = [];
  if (kind !== "all") {
    conditions.push("kind=?");
    values.push(kind);
  }
  if (query.before !== undefined) {
    const before = query.before;
    if (typeof before !== "string" || !/^\d+:[1-5]:[1-9]\d*$/.test(before))
      fail("Choose a valid activity cursor.");
    const [created, source, sourceId] = before.split(":").map(Number) as [
      number,
      number,
      number,
    ];
    if (![created, source, sourceId].every(Number.isSafeInteger))
      fail("Choose a valid activity cursor.");
    conditions.push(
      "(created<? OR (created=? AND source<?) OR (created=? AND source=? AND source_id<?))",
    );
    values.push(created, created, source, created, source, sourceId);
  }
  const now = Date.now();
  // Derive the timeline from durable records; no duplicate player event store.
  const rows = await all<PlayerActivity>(
    `SELECT * FROM (
    SELECT 1 source,b.id source_id,b.created,'gameplay' kind,'Bet placed' action,r.name room_name,b.round_number,b.side,b.amount,
      CAST(NULL AS BIGINT) payout,CAST(NULL AS TEXT) result,CAST(NULL AS TEXT) actor,CAST(NULL AS TEXT) device,CAST(NULL AS TEXT) end_reason
      FROM bets b LEFT JOIN rooms r ON r.id=b.room_id WHERE b.user_id=?
    UNION ALL
    SELECT 2,b.id,r.created,'gameplay','Bet settled',room.name,b.round_number,b.side,b.amount,b.payout,r.result,NULL,NULL,NULL
      FROM bets b JOIN rounds r ON r.room_id=b.room_id AND r.round_number=b.round_number LEFT JOIN rooms room ON room.id=b.room_id
      WHERE b.user_id=? AND b.settled=1
    UNION ALL
    SELECT 3,h.id,h.created,'session','Signed in',NULL,NULL,NULL,NULL,NULL,NULL,NULL,h.device,NULL
      FROM session_history h WHERE h.user_id=? AND h.created IS NOT NULL
    UNION ALL
    SELECT 4,h.id,COALESCE(h.ended,h.expires),'session','Session ended',NULL,NULL,NULL,NULL,NULL,NULL,NULL,h.device,COALESCE(h.end_reason,'expired')
      FROM session_history h WHERE h.user_id=? AND (h.ended IS NOT NULL OR h.expires<=?)
    UNION ALL
    SELECT 5,a.id,a.created,'account',a.action,NULL,NULL,NULL,NULL,NULL,NULL,a.actor_name,NULL,NULL
      FROM audit a WHERE a.target=? AND a.outcome='success'
  ) activity ${conditions.length ? "WHERE " + conditions.join(" AND ") : ""} ORDER BY created DESC,source DESC,source_id DESC LIMIT 31`,
    id,
    id,
    id,
    id,
    now,
    `Player #${id}`,
    ...values,
  );
  const activities = rows.slice(0, 30),
    last = activities.at(-1);
  return {
    activities,
    nextCursor:
      rows.length > 30 && last
        ? `${last.created}:${last.source}:${last.source_id}`
        : null,
  };
}
