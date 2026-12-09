import { getQuery, type H3Event } from "h3";
import { all } from "./db";
import { fail } from "./errors";
import type { Audit } from "../../shared/types/game";

export const auditFrom =
  "FROM audit a LEFT JOIN users u ON u.id=a.admin_id LEFT JOIN rooms r ON r.id=a.room_id";
export const auditFields =
  "a.*,COALESCE(a.actor_name,u.first_name || ' ' || u.last_name,'Unknown actor') name,r.name room_name";
export function auditWhere(conditions: string[]) {
  return conditions.length ? "WHERE " + conditions.join(" AND ") : "";
}
export function auditInteger(value: unknown, label: string) {
  if (
    typeof value !== "string" ||
    !/^[1-9]\d*$/.test(value) ||
    !Number.isSafeInteger(Number(value))
  )
    fail(`Choose a valid ${label}.`);
  return Number(value);
}
function day(value: unknown) {
  const start =
    typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
      ? Date.parse(`${value}T00:00:00+08:00`)
      : NaN;
  if (
    !Number.isFinite(start) ||
    new Date(start + 8 * 3600000).toISOString().slice(0, 10) !== value
  )
    fail("Choose a valid audit date.");
  return start;
}
export function auditFilters(event: H3Event) {
  const user = event.context.user!;
  const query = getQuery(event);
  const conditions: string[] = [];
  const values: (string | number)[] = [];
  if (!user.isSuperAdmin) {
    conditions.push(
      "a.room_id IN (SELECT room_id FROM staff_rooms WHERE user_id=?)",
    );
    values.push(user.id);
  }
  if (query.search !== undefined) {
    if (typeof query.search !== "string" || query.search.length > 100)
      fail("Use at most 100 characters to search activity.");
    if (query.search.trim()) {
      conditions.push(
        "lower(COALESCE(a.actor_name,u.first_name || ' ' || u.last_name,'Unknown actor') || ' ' || COALESCE(a.action,'') || ' ' || COALESCE(a.target,'') || ' ' || COALESCE(r.name,'') || ' ' || COALESCE(a.reason,'')) LIKE ?",
      );
      values.push(`%${query.search.trim().toLowerCase()}%`);
    }
  }
  for (const [key, column, choices] of [
    ["outcome", "a.outcome", ["success", "failure", "unknown"]],
    [
      "actor_kind",
      "a.actor_kind",
      ["staff", "detector", "system", "unauthenticated", "unknown"],
    ],
  ] as const) {
    if (query[key] !== undefined) {
      const value = query[key];
      if (
        typeof value !== "string" ||
        !(choices as readonly string[]).includes(value)
      )
        fail(`Choose a valid ${key === "outcome" ? "outcome" : "actor type"}.`);
      conditions.push(`${column}=?`);
      values.push(value);
    }
  }
  if (query.room_id !== undefined) {
    conditions.push("a.room_id=?");
    values.push(auditInteger(query.room_id, "room"));
  }
  const from = query.from === undefined ? undefined : day(query.from);
  const to = query.to === undefined ? undefined : day(query.to);
  if (from !== undefined && to !== undefined && from > to)
    fail("The start date must be on or before the end date.");
  if (from !== undefined) {
    conditions.push("a.created>=?");
    values.push(from);
  }
  if (to !== undefined) {
    conditions.push("a.created<?");
    values.push(to + 86400000);
  }
  return { conditions, values };
}
export function auditRows(
  conditions: string[],
  values: (string | number)[],
  limit: number,
  offset = 0,
) {
  return all<Audit>(
    `SELECT ${auditFields} ${auditFrom} ${auditWhere(conditions)} ORDER BY a.id DESC LIMIT ? OFFSET ?`,
    ...values,
    limit,
    offset,
  );
}
