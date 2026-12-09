export function creditSchema(postgres: boolean) {
  const integer = postgres ? "BIGINT" : "INTEGER";
  return `CREATE TABLE IF NOT EXISTS credit_purchases(
    id TEXT PRIMARY KEY, user_id ${integer} NOT NULL REFERENCES users(id),
    request_id TEXT NOT NULL, mode TEXT NOT NULL CHECK(mode IN ('test','live')),
    business_id TEXT NOT NULL, bundle_id TEXT NOT NULL,
    credits ${integer} NOT NULL CHECK(credits > 0),
    price ${integer} NOT NULL CHECK(price > 0), fee ${integer} NOT NULL CHECK(fee >= 0),
    total ${integer} NOT NULL CHECK(total = price + fee),
    allowed_channels TEXT NOT NULL, status TEXT NOT NULL,
    session_id TEXT, checkout_url TEXT, created ${integer} NOT NULL,
    expires ${integer}, credited_at ${integer}, checked_at ${integer} NOT NULL DEFAULT 0,
    review_reason TEXT, UNIQUE(user_id,request_id), UNIQUE(mode,session_id)
  );
  CREATE INDEX IF NOT EXISTS credit_purchases_pending ON credit_purchases(mode,status,checked_at);
  CREATE INDEX IF NOT EXISTS credit_purchases_user ON credit_purchases(user_id,created);
  CREATE TABLE IF NOT EXISTS credit_receipts(
    mode TEXT NOT NULL, payment_id TEXT NOT NULL,
    purchase_id TEXT NOT NULL UNIQUE REFERENCES credit_purchases(id),
    amount ${integer} NOT NULL, credits ${integer} NOT NULL, created ${integer} NOT NULL,
    PRIMARY KEY(mode,payment_id)
  );`;
}
