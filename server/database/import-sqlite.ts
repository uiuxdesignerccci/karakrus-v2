import { randomUUID } from "node:crypto";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { Database } from "./index.ts";
import { tables } from "./postgres.ts";

type Row = Record<string, SQLInputValue>;
const legacyRoomDefaults: Row = {
  min_players: 2,
  game_mode: "live",
  auto_toss_delay: 30,
  auto_toss: 0,
  visibility: "public",
  stream_provider: "off",
  youtube_video_id: "",
  srs_whep_url: "",
  staff_stream_provider: "off",
  staff_srs_whep_url: "",
  coin_detection_mode: "off",
  coin_detection_roi: "[0,0,1,1]",
};
const moneyColumns: Record<string, string[]> = {
  users: ["balance"],
  rooms: ["pool_kara", "pool_krus"],
  bets: ["amount", "payout"],
  rounds: ["pool", "fee"],
  credit_purchases: ["credits", "price", "fee", "total"],
  credit_receipts: ["amount", "credits"],
};

export async function importSQLite(source: string, url: string) {
  if (!url)
    throw new Error("DATABASE_URL is required for the PostgreSQL destination.");
  const sqlite = new DatabaseSync(source, { readOnly: true });
  let destination: Database | undefined;
  try {
    // Hold one source snapshot; the app must remain stopped throughout cutover.
    sqlite.exec("BEGIN");
    const sourceTables = new Set(
      (
        sqlite
          .prepare("SELECT name FROM sqlite_master WHERE type='table'")
          .all() as { name: string }[]
      ).map((row) => row.name),
    );
    if (!sourceTables.has("users") || !sourceTables.has("rooms"))
      throw new Error(
        "Source must contain the Kara Krus users and rooms tables.",
      );
    const unknown = [...sourceTables].filter(
      (name) =>
        !tables.includes(name as (typeof tables)[number]) &&
        !name.startsWith("sqlite_"),
    );
    if (unknown.length)
      throw new Error(`Unsupported source tables: ${unknown.join(", ")}`);
    destination = new Database({ url });
    const db = destination;
    await db.initialized();
    return await db.transaction(async () => {
      await db.run("SELECT pg_advisory_xact_lock(746321, 1)");
      const counts: Record<string, number> = {};
      for (const table of tables) {
        if ((await db.get<{ n: number }>(`SELECT COUNT(*) n FROM ${table}`))!.n)
          throw new Error(
            "Destination must have empty application tables; import before starting the app.",
          );
      }
      for (const table of tables) {
        const columns = await db.all<{
          column_name: string;
          data_type: string;
        }>(
          "SELECT column_name,data_type FROM information_schema.columns WHERE table_schema=current_schema() AND table_name=? ORDER BY ordinal_position",
          table,
        );
        const allowed = new Set(columns.map((column) => column.column_name));
        let rows = table !== "room_presence" && sourceTables.has(table)
          ? (sqlite.prepare(`SELECT * FROM ${table}`).all() as Row[])
          : [];
        if (table === "push_subscriptions") {
          const retainedSessions = new Set((await db.all<{ id: string }>("SELECT id FROM sessions")).map((session) => session.id));
          rows = rows.filter((row) => retainedSessions.has(String(row.session_id)));
        }
        if (table === "push_deliveries") {
          const retainedSubscriptions = new Set((await db.all<{ id: string }>("SELECT id FROM push_subscriptions")).map((subscription) => subscription.id));
          rows = rows.filter((row) => retainedSubscriptions.has(String(row.subscription_id)));
        }
        for (const row of rows) {
          for (const key of Object.keys(row)) {
            if (!allowed.has(key))
              throw new Error(`Unsupported source column: ${table}.${key}`);
          }
          for (const column of columns) {
            const value = row[column.column_name];
            if (
              ["bigint", "integer"].includes(column.data_type) &&
              value != null &&
              (typeof value !== "number" ||
                !Number.isSafeInteger(value) ||
                (column.data_type === "integer" &&
                  (value < -2147483648 || value > 2147483647)))
            )
              throw new Error(
                `Invalid integer: ${table}.${column.column_name}`,
              );
          }
        }
        if (table === "sessions") {
          const original = rows.length;
          const retained = new Map<SQLInputValue, Row>();
          for (const row of rows) {
            if (
              typeof row.expires !== "number" ||
              !Number.isSafeInteger(row.expires)
            )
              throw new Error("Invalid integer: sessions.expires");
            if (row.expires <= Date.now()) continue;
            const previous = retained.get(row.user_id!);
            if (
              !previous ||
              Number(row.expires) > Number(previous.expires) ||
              (row.expires === previous.expires &&
                String(row.token) > String(previous.token))
            )
              retained.set(row.user_id!, row);
          }
          rows = [...retained.values()];
          for (const row of rows) if (row.id == null) row.id = randomUUID();
          counts.discarded_sessions = original - rows.length;
        }
        const totals: Record<string, bigint> = {};
        for (const row of rows) {
          if (table === "rooms") {
            for (const [key, value] of Object.entries(legacyRoomDefaults))
              if (!(key in row)) row[key] = value;
            if (["youtube", "legacy"].includes(String(row.stream_provider)))
              row.stream_provider = "off";
          }
          if (
            table === "coin_detection_attempts" &&
            ["connecting", "waiting", "detecting", "proposed"].includes(
              String(row.status),
            )
          ) {
            row.status = "unavailable";
            row.message = "Imported detection requires staff retry.";
            row.settle_at = null;
            row.lease_until = 0;
          }
          for (const key of moneyColumns[table] ?? [])
            totals[key] =
              (totals[key] ?? 0n) + BigInt((row[key] as number) ?? 0);
          const names = Object.keys(row);
          await db.run(
            `INSERT INTO ${table}(${names.map((name) => `"${name}"`).join(",")}) VALUES(${names.map(() => "?").join(",")})`,
            ...names.map((name) => row[name]!),
          );
        }
        const count = (await db.get<{ n: number }>(
          `SELECT COUNT(*) n FROM ${table}`,
        ))!.n;
        if (count !== rows.length)
          throw new Error(`Row count mismatch: ${table}`);
        for (const [key, expected] of Object.entries(totals)) {
          // Compare exact text totals rather than rounding large aggregate values.
          const actual = await db.get<{ total: string }>(
            `SELECT COALESCE(SUM(${key}),0)::text total FROM ${table}`,
          );
          if (BigInt(actual!.total) !== expected)
            throw new Error(`Financial total mismatch: ${table}.${key}`);
        }
        counts[table] = count;
      }
      // Foreign keys validate references as rows are inserted. Audit actor IDs intentionally
      // retain the existing schema's historical, non-FK semantics.
      for (const table of [
        "staff_roles",
        "users",
        "rooms",
        "bets",
        "rounds",
        "audit",
        "room_messages",
        "session_history",
        "player_notifications",
      ]) {
        const highWater =
          table === "room_messages" && sourceTables.has("sqlite_sequence")
            ? Number(
                (
                  sqlite
                    .prepare("SELECT seq FROM sqlite_sequence WHERE name=?")
                    .get(table) as { seq: number } | undefined
                )?.seq ?? 0,
              )
            : 0;
        if (!Number.isSafeInteger(highWater))
          throw new Error("Invalid message sequence.");
        await db.run(
          `SELECT setval(pg_get_serial_sequence('${table}','id'), GREATEST(COALESCE(MAX(id),1),1,${highWater}), COUNT(*)>0 OR ${highWater}>0) FROM ${table}`,
        );
      }
      await db.run(`INSERT INTO session_history(session_id,user_id,device,location,created,last_seen,expires)
        SELECT id,user_id,device,location,created,last_seen,expires FROM sessions WHERE id IS NOT NULL AND user_id IS NOT NULL
        ON CONFLICT(session_id) DO NOTHING`);
      counts.session_history = (await db.get<{ n: number }>(
        "SELECT COUNT(*) n FROM session_history",
      ))!.n;
      return counts;
    });
  } finally {
    sqlite.close();
    await destination?.close();
  }
}
