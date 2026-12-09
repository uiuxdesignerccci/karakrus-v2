import { randomUUID } from "node:crypto";
import type {
  CreditPurchase,
  PaymentMode,
  PurchaseStatus,
} from "../../shared/types/credits";
import type { UserRecord } from "../types/records";
import { all, get, getForUpdate, run, transaction } from "./db";
import { creditConfiguration } from "./creditConfig";
import {
  checkoutUrl,
  xendit,
  XenditError,
  type XenditPayment,
  type XenditSession,
} from "./xendit";
import { coinUnits } from "../../shared/utils/coins";
import { writeAudit } from "./audit";
import { notifyPlayers, notificationCoins } from "./notifications";
import { broadcast } from "./events";
import { fail } from "./errors";

export interface PurchaseRecord {
  id: string;
  user_id: number;
  request_id: string;
  mode: PaymentMode;
  business_id: string;
  bundle_id: string;
  credits: number;
  price: number;
  fee: number;
  total: number;
  allowed_channels: string;
  status: PurchaseStatus;
  session_id: string | null;
  checkout_url: string | null;
  created: number;
  expires: number | null;
  credited_at: number | null;
  checked_at: number;
  review_reason: string | null;
}

// Persist the wallet type so an environment-variable change cannot convert demo funds.
async function bindWallet(mode: PaymentMode) {
  const wallet = mode === "test" ? "demo" : "live";
  await run(
    "INSERT INTO settings(key,value) VALUES('credit_wallet_mode',?) ON CONFLICT(key) DO NOTHING",
    wallet,
  );
  const binding = await get<{ value: string }>(
    "SELECT value FROM settings WHERE key='credit_wallet_mode'",
  );
  if (binding?.value !== wallet)
    fail("This database belongs to a different payment environment.", 403);
}

export function publicPurchase(row: PurchaseRecord): CreditPurchase {
  return {
    id: row.id,
    bundleId: row.bundle_id,
    mode: row.mode,
    credits: row.credits / 100,
    price: row.price,
    fee: row.fee,
    total: row.total,
    status: row.status,
    checkoutUrl:
      row.status === "pending" && (!row.expires || row.expires > Date.now())
        ? checkoutUrl(row.checkout_url)
        : null,
    created: row.created,
    expires: row.expires,
    creditedAt: row.credited_at,
  };
}

export async function ownedPurchase(id: string, userId: number) {
  const row = await get<PurchaseRecord>(
    "SELECT * FROM credit_purchases WHERE id=? AND user_id=?",
    id,
    userId,
  );
  if (!row) fail("Purchase not found.", 404);
  return publicPurchase(row);
}

export async function activePurchases(userId: number) {
  const rows = await all<PurchaseRecord>(
    `SELECT * FROM credit_purchases WHERE user_id=?
     AND status IN ('creating','pending','confirming','review')
     ORDER BY created DESC,id DESC LIMIT 5`,
    userId,
  );
  return rows.map(publicPurchase);
}

export async function cancelPurchase(id: string, userId: number) {
  const row = await get<PurchaseRecord>(
    "SELECT * FROM credit_purchases WHERE id=? AND user_id=?",
    id,
    userId,
  );
  if (!row) fail("Purchase not found.", 404);
  const config = creditConfiguration();
  if (
    !config.credentialsReady ||
    row.mode !== config.mode ||
    row.business_id !== config.businessId
  )
    fail("Payment environment does not match.", 403);
  if (["paid", "canceled", "expired"].includes(row.status))
    return publicPurchase(row);
  if (row.status !== "pending" || !providerId(row.session_id, "ps-"))
    fail("Only an awaiting payment checkout can be stopped.", 409);
  const path = `/sessions/${encodeURIComponent(row.session_id)}`;
  const uncertain = () =>
    fail(
      "We couldn’t confirm that the payment stopped. Check its status before trying again.",
      503,
    );
  try {
    await syncSession(await xendit<XenditSession>(path), id);
  } catch {
    return uncertain();
  }
  const current = await ownedPurchase(id, userId);
  if (current.status !== "pending") return current;
  try {
    await syncSession(await xendit<XenditSession>(`${path}/cancel`, {}), id);
  } catch {
    // A lost response or completed payment can make the cancel result uncertain.
    try {
      await syncSession(await xendit<XenditSession>(path), id);
    } catch {
      return uncertain();
    }
  }
  const result = await ownedPurchase(id, userId);
  if (result.status === "pending") return uncertain();
  return result;
}

export async function createPurchase(
  user: UserRecord,
  input: { bundleId: string; requestId: string; quote: string },
) {
  const config = creditConfiguration();
  const outcome = await transaction(async () => {
    const player = await getForUpdate<UserRecord>(
      "SELECT * FROM users WHERE id=?",
      user.id,
    );
    if (
      !player ||
      player.role !== "player" ||
      player.active !== 1 ||
      player.verified !== 1
    )
      fail("A verified player account is required.", 403);
    const existing = await get<PurchaseRecord>(
      "SELECT * FROM credit_purchases WHERE user_id=? AND request_id=?",
      user.id,
      input.requestId,
    );
    if (existing) {
      if (existing.bundle_id !== input.bundleId)
        fail("This checkout request belongs to another bundle.", 409);
      return { row: existing, created: false };
    }
    if (!config.catalogue.enabled)
      fail("Credit purchases are currently unavailable.", 503);
    await bindWallet(config.mode);
    const bundle = config.catalogue.bundles.find(
      (item) => item.id === input.bundleId,
    );
    if (!bundle?.available || bundle.total === null || bundle.fee === null)
      fail("This bundle is unavailable for the current payment options.", 400);
    if (bundle.quote !== input.quote)
      fail("Prices have changed. Refresh the bundles before continuing.", 409);
    const outstanding = await get<{ n: number }>(
      "SELECT COUNT(*) n FROM credit_purchases WHERE user_id=? AND status IN ('creating','pending','confirming')",
      user.id,
    );
    if (outstanding!.n >= 5)
      fail(
        "Please complete an existing checkout before starting another.",
        409,
      );
    const allowed = config.channels
      .filter(
        (channel) =>
          bundle.total! >= channel.min && bundle.total! <= channel.max,
      )
      .map((channel) => channel.code);
    const id = randomUUID();
    await run(
      `INSERT INTO credit_purchases(id,user_id,request_id,mode,business_id,bundle_id,credits,price,fee,total,allowed_channels,status,created,checked_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,'creating',?,?)`,
      id,
      user.id,
      input.requestId,
      config.mode,
      config.businessId,
      bundle.id,
      bundle.credits * 100,
      bundle.price,
      bundle.fee,
      bundle.total,
      JSON.stringify(allowed),
      Date.now(),
      Date.now(),
    );
    return {
      row: (await get<PurchaseRecord>(
        "SELECT * FROM credit_purchases WHERE id=?",
        id,
      ))!,
      created: true,
    };
  });
  if (!outcome.created) return publicPurchase(outcome.row);
  const row = outcome.row;
  const returnUrl = `${config.origin}/buy-credits/${row.id}`;
  try {
    const session = await xendit<XenditSession>("/sessions", {
      reference_id: row.id,
      session_type: "PAY",
      mode: "PAYMENT_LINK",
      capture_method: "AUTOMATIC",
      allow_save_payment_method: "DISABLED",
      country: "PH",
      currency: "PHP",
      amount: row.total / 100,
      description: `Kara Krus — ${row.credits / 100} redeemable game credits`,
      allowed_payment_channels: JSON.parse(row.allowed_channels),
      expires_at: new Date(Date.now() + 30 * 60000).toISOString(),
      success_return_url: returnUrl,
      cancel_return_url: returnUrl,
      metadata: { purchase_id: row.id },
      items: [
        {
          reference_id: row.bundle_id,
          type: "DIGITAL_PRODUCT",
          name: `${row.credits / 100} game credits`,
          category: "GAME_CREDITS",
          net_unit_amount: row.price / 100,
          quantity: 1,
        },
        ...(row.fee
          ? [
              {
                reference_id: "processing-fee",
                type: "FEE",
                name: "Processing fee",
                category: "PROCESSING_FEE",
                net_unit_amount: row.fee / 100,
                quantity: 1,
              },
            ]
          : []),
      ],
    });
    // The response must describe this purchase, even if a webhook beat it here.
    await syncSession(session, row.id);
  } catch (error) {
    await run(
      "UPDATE credit_purchases SET status=?,checked_at=? WHERE id=? AND status='creating' AND session_id IS NULL",
      error instanceof XenditError && error.definitive
        ? "failed"
        : "confirming",
      Date.now(),
      row.id,
    );
    console.error("Credit checkout needs attention:", row.id);
  }
  return ownedPurchase(row.id, user.id);
}

const providerId = (value: unknown, prefix: string): value is string =>
  typeof value === "string" &&
  value.startsWith(prefix) &&
  /^[a-zA-Z0-9-]{6,160}$/.test(value);
const minorAmount = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value)
    ? coinUnits(String(value))
    : null;

async function review(row: PurchaseRecord, reason: string) {
  if (row.review_reason === reason) return;
  await run(
    "UPDATE credit_purchases SET status=?,review_reason=?,checked_at=? WHERE id=?",
    row.status === "paid" ? "paid" : "review",
    reason,
    Date.now(),
    row.id,
  );
  await writeAudit(null, null, `Credit purchase ${row.id} requires review`, {
    target: `Player #${row.user_id}`,
    outcome: "failure",
    reason,
  });
}

async function syncSession(
  session: XenditSession,
  expectedId: string,
  paymentHint?: string,
) {
  const config = creditConfiguration();
  const purchase = await get<PurchaseRecord>(
    "SELECT * FROM credit_purchases WHERE id=?",
    expectedId,
  );
  if (!purchase) return;
  if (
    !config.credentialsReady ||
    purchase.mode !== config.mode ||
    purchase.business_id !== config.businessId
  )
    fail("Payment environment does not match.", 403);
  const valid =
    session &&
    providerId(session.payment_session_id, "ps-") &&
    session.reference_id === purchase.id &&
    session.business_id === purchase.business_id &&
    session.country === "PH" &&
    session.currency === "PHP" &&
    minorAmount(session.amount) === purchase.total &&
    session.session_type === "PAY" &&
    session.mode === "PAYMENT_LINK" &&
    (!session.capture_method || session.capture_method === "AUTOMATIC") &&
    ["ACTIVE", "COMPLETED", "EXPIRED", "CANCELED"].includes(session.status) &&
    Number.isFinite(Date.parse(session.expires_at)) &&
    (session.status !== "ACTIVE" ||
      Boolean(checkoutUrl(session.payment_link_url)));
  if (
    !valid ||
    (purchase.session_id && session.payment_session_id !== purchase.session_id)
  ) {
    await transaction(async () => {
      const locked = (await getForUpdate<PurchaseRecord>(
        "SELECT * FROM credit_purchases WHERE id=?",
        purchase.id,
      ))!;
      await review(locked, "session_mismatch");
    });
    return;
  }
  await transaction(async () => {
    const locked = (await getForUpdate<PurchaseRecord>(
      "SELECT * FROM credit_purchases WHERE id=?",
      purchase.id,
    ))!;
    if (locked.session_id && locked.session_id !== session.payment_session_id) {
      await review(locked, "session_mismatch");
      return;
    }
    const status: PurchaseStatus =
      session.status === "ACTIVE"
        ? "pending"
        : session.status === "COMPLETED"
          ? "confirming"
          : session.status === "EXPIRED"
            ? "expired"
            : "canceled";
    const keepStatus =
      locked.status === "paid" ||
      locked.status === "canceled" ||
      locked.status === "expired" ||
      (locked.status === "review" &&
        locked.review_reason !== "creation_unknown");
    await run(
      "UPDATE credit_purchases SET session_id=?,checkout_url=?,expires=?,status=?,checked_at=? WHERE id=?",
      session.payment_session_id,
      checkoutUrl(session.payment_link_url),
      Date.parse(session.expires_at),
      keepStatus ? locked.status : status,
      Date.now(),
      purchase.id,
    );
    if (!keepStatus && status === "canceled")
      await writeAudit(
        null,
        null,
        `Credit checkout ${locked.id} canceled for Player #${locked.user_id}`,
        {
          target: `Player #${locked.user_id}`,
        },
      );
  });
  const paymentId = session.payment_id || paymentHint;
  if (!providerId(paymentId, "py-")) {
    broadcast();
    return;
  }
  const payment = await xendit<XenditPayment>(
    `/v3/payments/${encodeURIComponent(paymentId)}`,
  );
  await transaction(async () => {
    const row = (await getForUpdate<PurchaseRecord>(
      "SELECT * FROM credit_purchases WHERE id=?",
      purchase.id,
    ))!;
    if (row.status === "review" && row.review_reason !== "creation_unknown")
      return;
    const requestId =
      session.payment_request_id || session.latest_payment_request_id;
    const linked = session.payment_id
      ? session.payment_id === payment.payment_id
      : Boolean(requestId && payment.payment_request_id === requestId);
    const captures = Array.isArray(payment.captures) ? payment.captures : [];
    const captureIds = new Set(captures.map((capture) => capture.capture_id));
    const captured = captures.reduce((sum, capture) => {
      const amount = minorAmount(capture.capture_amount);
      return amount === null || !Number.isSafeInteger(sum + amount)
        ? NaN
        : sum + amount;
    }, 0);
    if (
      !linked ||
      payment.payment_id !== paymentId ||
      payment.business_id !== row.business_id ||
      payment.country !== "PH" ||
      payment.currency !== "PHP" ||
      minorAmount(payment.request_amount) !== row.total ||
      payment.capture_method !== "AUTOMATIC" ||
      !JSON.parse(row.allowed_channels).includes(payment.channel_code)
    ) {
      await review(row, "payment_mismatch");
      return;
    }
    // An authorization or a failed attempt does not establish collection.
    if (payment.status !== "SUCCEEDED") return;
    if (
      captured !== row.total ||
      captureIds.size !== captures.length ||
      captures.some((capture) => !providerId(capture.capture_id, "c"))
    ) {
      await review(row, "capture_mismatch");
      return;
    }
    const receipt = await get<{ purchase_id: string }>(
      "SELECT purchase_id FROM credit_receipts WHERE mode=? AND payment_id=?",
      row.mode,
      paymentId,
    );
    if (receipt) {
      if (receipt.purchase_id !== row.id)
        await review(row, "payment_already_used");
      return;
    }
    if (row.status === "paid") {
      await review(row, "additional_payment");
      return;
    }
    const player = await getForUpdate<{ balance: number }>(
      "SELECT balance FROM users WHERE id=?",
      row.user_id,
    );
    if (!player || !Number.isSafeInteger(player.balance + row.credits)) {
      await review(row, "balance_overflow");
      return;
    }
    await bindWallet(row.mode);
    const now = Date.now();
    // ON CONFLICT also handles simultaneous reuse of one payment across purchases.
    const receiptInsert = await run(
      "INSERT INTO credit_receipts(mode,payment_id,purchase_id,amount,credits,created) VALUES(?,?,?,?,?,?) ON CONFLICT DO NOTHING",
      row.mode,
      paymentId,
      row.id,
      row.total,
      row.credits,
      now,
    );
    if (!receiptInsert.changes) {
      await review(row, "payment_already_used");
      return;
    }
    await run(
      "UPDATE users SET balance=balance+? WHERE id=?",
      row.credits,
      row.user_id,
    );
    await run(
      "UPDATE credit_purchases SET status='paid',credited_at=?,review_reason=NULL WHERE id=?",
      now,
      row.id,
    );
    await notifyPlayers([row.user_id], {
      kind: "coins_received",
      title: "Credits added",
      body: `${notificationCoins(row.credits)} purchased credits were added to your balance.${row.mode === "test" ? " Test payment — demo coins only." : ""}`,
      event_key: `purchase:${row.id}`,
    });
    await writeAudit(
      null,
      null,
      `Credited purchase ${row.id}: ${notificationCoins(row.credits)} coins (${row.mode})`,
      { target: `Player #${row.user_id}` },
    );
  });
  broadcast();
}

export async function paymentWebhook(body: Record<string, unknown>) {
  const config = creditConfiguration();
  if (body.business_id !== config.businessId)
    fail("Payment merchant does not match.", 403);
  const data = body.data;
  if (!data || typeof data !== "object" || Array.isArray(data))
    fail("Invalid payment notification.");
  const details = data as Record<string, unknown>;
  if (String(body.event).startsWith("payment_session.")) {
    if (!providerId(details.payment_session_id, "ps-"))
      fail("Invalid payment session.");
    const session = await xendit<XenditSession>(
      `/sessions/${encodeURIComponent(details.payment_session_id)}`,
    );
    if (session.business_id !== config.businessId)
      fail("Payment merchant does not match.", 403);
    await syncSession(session, session.reference_id);
  } else if (
    body.event === "payment.capture" ||
    body.event === "payment.failure"
  ) {
    if (!providerId(details.payment_id, "py-")) fail("Invalid payment.");
    const payment = await xendit<XenditPayment>(
      `/v3/payments/${encodeURIComponent(details.payment_id)}`,
    );
    if (payment.business_id !== config.businessId)
      fail("Payment merchant does not match.", 403);
    const row = await get<PurchaseRecord>(
      "SELECT * FROM credit_purchases WHERE id=? AND mode=?",
      payment.reference_id,
      config.mode,
    );
    if (row?.session_id) {
      const session = await xendit<XenditSession>(
        `/sessions/${encodeURIComponent(row.session_id)}`,
      );
      await syncSession(session, row.id, payment.payment_id);
    }
    // Session webhooks and reconciliation cover captures without the merchant reference.
  }
}

export async function reconcileCreditPurchases() {
  const config = creditConfiguration();
  if (!config.credentialsReady) return;
  const rows = await all<PurchaseRecord>(
    `SELECT * FROM credit_purchases WHERE mode=? AND business_id=?
     AND status IN ('creating','pending','confirming') AND checked_at<? ORDER BY checked_at LIMIT 5`,
    config.mode,
    config.businessId,
    Date.now() - 60000,
  );
  for (const row of rows) {
    const claimed = await run(
      "UPDATE credit_purchases SET checked_at=? WHERE id=? AND checked_at=?",
      Date.now(),
      row.id,
      row.checked_at,
    );
    if (!claimed.changes) continue;
    if (!row.session_id) {
      if (row.created < Date.now() - 30 * 60000)
        await transaction(async () => {
          const locked = (await getForUpdate<PurchaseRecord>(
            "SELECT * FROM credit_purchases WHERE id=?",
            row.id,
          ))!;
          if (!locked.session_id && locked.status !== "paid")
            await review(locked, "creation_unknown");
        });
      continue;
    }
    try {
      const session = await xendit<XenditSession>(
        `/sessions/${encodeURIComponent(row.session_id)}`,
      );
      await syncSession(session, row.id);
    } catch {
      console.error("Credit reconciliation will retry:", row.id);
    }
  }
}
