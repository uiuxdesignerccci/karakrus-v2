import { randomUUID } from "node:crypto";
import type { Database } from "../../server/database/index.ts";
import { PURCHASE_STATUS_LABELS } from "../../shared/utils/credits.ts";
import type {
  PaymentMode,
  PurchaseStatus,
} from "../../shared/types/credits.ts";

export async function seedCreditHistory(db: Database) {
  const player = (await db.get<{ id: number }>(
    "SELECT id FROM users WHERE username='player_zero'",
  ))!;
  const other = (await db.get<{ id: number }>(
    "SELECT id FROM users WHERE username='player'",
  ))!;
  const fixtures: {
    id: string;
    userId: number;
    status: PurchaseStatus;
    mode: PaymentMode;
    bundleId: string;
    created: number;
  }[] = [];
  async function add(
    userId: number,
    status: PurchaseStatus,
    mode: PaymentMode,
    bundleId: string,
    created: number,
  ) {
    const id = randomUUID();
    const price = Number(bundleId) * 100;
    await db.run(
      `INSERT INTO credit_purchases(id,user_id,request_id,mode,business_id,bundle_id,credits,price,fee,total,allowed_channels,status,created,checked_at,credited_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      id,
      userId,
      randomUUID(),
      mode,
      "private-history-merchant",
      bundleId,
      price,
      price,
      29,
      price + 29,
      '["GCASH"]',
      status,
      created,
      Date.now(),
      status === "paid" ? created + 1000 : null,
    );
    fixtures.push({ id, userId, status, mode, bundleId, created });
    return id;
  }
  const statuses = Object.keys(PURCHASE_STATUS_LABELS) as PurchaseStatus[];
  const start = Date.parse("2026-12-08T00:00:00+08:00");
  for (let i = 0; i < 24; i++) {
    await add(
      player.id,
      statuses[i % statuses.length]!,
      i % 3 === 0 ? "live" : "test",
      i % 2 === 0 ? "100" : "500",
      start + i * 60000,
    );
  }
  await add(player.id, "paid", "test", "100", start - 1);
  await add(player.id, "paid", "test", "100", start + 86400000 - 1);
  await add(player.id, "paid", "test", "100", start + 86400000);
  await add(other.id, "paid", "test", "500", start + 3600000);
  return { playerId: player.id, otherId: other.id, fixtures, start };
}
