import { all, get } from "./db";
import { fail } from "./errors";
import { publicPurchase, type PurchaseRecord } from "./creditPurchases";
import {
  CREDIT_BUNDLES,
  PURCHASE_STATUS_LABELS,
} from "../../shared/utils/credits";
import type { CreditPurchaseHistory } from "../../shared/types/credits";

function day(value: unknown) {
  const start =
    typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
      ? Date.parse(`${value}T00:00:00+08:00`)
      : NaN;
  if (
    !Number.isFinite(start) ||
    new Date(start + 8 * 3600000).toISOString().slice(0, 10) !== value
  )
    fail("Choose a valid payment date.");
  return start;
}

export async function creditHistory(
  query: Record<string, unknown>,
  playerId?: number,
): Promise<CreditPurchaseHistory> {
  const conditions: string[] = [];
  const values: (string | number)[] = [];
  if (playerId !== undefined) {
    conditions.push("p.user_id=?");
    values.push(playerId);
  }
  if (query.search !== undefined) {
    if (typeof query.search !== "string" || query.search.length > 100)
      fail("Use at most 100 characters to search payments.");
    const search = query.search.trim().toLowerCase();
    if (search) {
      const fields =
        playerId === undefined
          ? "p.id || ' ' || u.first_name || ' ' || u.last_name || ' ' || u.email"
          : "p.id";
      conditions.push(`lower(${fields}) LIKE ? ESCAPE '\\'`);
      values.push("%" + search.replace(/[\\%_]/g, "\\$&") + "%");
    }
  }
  for (const [key, column, choices] of [
    ["status", "p.status", Object.keys(PURCHASE_STATUS_LABELS)],
    ["mode", "p.mode", ["test", "live"]],
    ["bundle_id", "p.bundle_id", CREDIT_BUNDLES.map(String)],
  ] as const) {
    if (query[key] !== undefined) {
      const value = query[key];
      if (
        typeof value !== "string" ||
        !choices.some((choice) => choice === value)
      )
        fail(`Choose a valid payment ${key === "bundle_id" ? "bundle" : key}.`);
      conditions.push(`${column}=?`);
      values.push(value);
    }
  }
  const from = query.from === undefined ? undefined : day(query.from);
  const to = query.to === undefined ? undefined : day(query.to);
  if (from !== undefined && to !== undefined && from > to)
    fail("The start date must be on or before the end date.");
  if (from !== undefined) {
    conditions.push("p.created>=?");
    values.push(from);
  }
  if (to !== undefined) {
    conditions.push("p.created<?");
    values.push(to + 86400000);
  }
  const page = query.page === undefined ? 1 : Number(query.page);
  const pageSize = 10;
  const offset = (page - 1) * pageSize;
  if (
    (query.page !== undefined &&
      (typeof query.page !== "string" || !/^[1-9]\d*$/.test(query.page))) ||
    !Number.isSafeInteger(page) ||
    !Number.isSafeInteger(offset)
  )
    fail("Choose a valid page.");
  const source = `FROM credit_purchases p JOIN users u ON u.id=p.user_id ${conditions.length ? "WHERE " + conditions.join(" AND ") : ""}`;
  const total = (await get<{ total: number }>(
    `SELECT COUNT(*) total ${source}`,
    ...values,
  ))!.total;
  const rows = await all<
    PurchaseRecord & {
      player_id: number;
      player_name: string;
      player_email: string;
    }
  >(
    `SELECT p.*,u.id player_id,u.first_name || ' ' || u.last_name player_name,u.email player_email ${source} ORDER BY p.created DESC,p.id DESC LIMIT ? OFFSET ?`,
    ...values,
    pageSize,
    offset,
  );
  return {
    purchases: rows.map((row) => {
      const { checkoutUrl, ...purchase } = publicPurchase(row);
      return {
        ...purchase,
        ...(playerId === undefined
          ? {
              player: {
                id: row.player_id,
                name: row.player_name,
                email: row.player_email,
              },
            }
          : {}),
      };
    }),
    page,
    pageSize,
    total,
  };
}
