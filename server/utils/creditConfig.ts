import { createHash } from "node:crypto";
import { env } from "node:process";
import type { CreditCatalogue, PaymentMode } from "../../shared/types/credits";
import { coinUnits } from "../../shared/utils/coins.ts";
import { CREDIT_BUNDLES } from "../../shared/utils/credits.ts";

interface PaymentChannel {
  code: string;
  min: number;
  max: number;
  customerFeeAllowed: true;
}

export function creditConfiguration() {
  const mode: PaymentMode =
    process.env.XENDIT_MODE === "live" ? "live" : "test";
  const secret = process.env.XENDIT_SECRET_KEY || "";
  const token = process.env.XENDIT_WEBHOOK_TOKEN || "";
  const businessId = process.env.XENDIT_BUSINESS_ID || "";
  const walletMode = process.env.CREDIT_WALLET_MODE || "demo";
  let origin = "";
  try {
    const url = new URL(process.env.XENDIT_RETURN_ORIGIN || "");
    if (url.protocol === "https:" && !url.username && !url.password)
      origin = url.origin;
  } catch {
    /* Checkout remains unavailable until an HTTPS origin is configured. */
  }
  const isolation =
    mode === "test" ? walletMode === "demo" : walletMode === "live";
  const keyMatches = secret.startsWith(
    mode === "test" ? "xnd_development_" : "xnd_production_",
  );
  const credentialsReady = Boolean(
    keyMatches &&
    token &&
    businessId &&
    isolation &&
    (!process.env.XENDIT_MODE || process.env.XENDIT_MODE === mode),
  );
  const liveReady =
    mode === "test" ||
    (env.NODE_ENV === "production" &&
      process.env.XENDIT_LIVE_APPROVED === "true");
  let channels: PaymentChannel[] = [];
  let fees: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(process.env.XENDIT_CHANNELS || "[]");
    if (Array.isArray(parsed))
      channels = parsed.filter(
        (channel): channel is PaymentChannel =>
          channel &&
          typeof channel === "object" &&
          typeof channel.code === "string" &&
          /^[A-Z0-9_]{2,64}$/.test(channel.code) &&
          Number.isSafeInteger(channel.min) &&
          channel.min > 0 &&
          Number.isSafeInteger(channel.max) &&
          channel.max >= channel.min &&
          channel.customerFeeAllowed === true,
      );
    const parsedFees: unknown = JSON.parse(
      process.env.XENDIT_BUNDLE_FEES || "{}",
    );
    if (
      parsedFees &&
      typeof parsedFees === "object" &&
      !Array.isArray(parsedFees)
    )
      fees = parsedFees as Record<string, unknown>;
  } catch {
    /* Invalid configuration fails closed. */
  }
  const enabled =
    process.env.XENDIT_PURCHASES_ENABLED === "true" &&
    credentialsReady &&
    liveReady &&
    Boolean(origin) &&
    channels.length > 0;
  const bundles = CREDIT_BUNDLES.map((credits) => {
    const id = String(credits);
    const price = credits * 100;
    const fee = typeof fees[id] === "string" ? coinUnits(fees[id]) : null;
    const total =
      fee !== null && Number.isSafeInteger(price + fee) ? price + fee : null;
    const eligible = channels.filter(
      (channel) =>
        total !== null && total >= channel.min && total <= channel.max,
    );
    const quote = createHash("sha256")
      .update(JSON.stringify([mode, id, price, fee, eligible]))
      .digest("hex");
    return {
      id,
      credits,
      price,
      fee,
      total,
      available: enabled && eligible.length > 0,
      quote,
    };
  });
  const available = enabled && bundles.some((bundle) => bundle.available);
  const catalogue: CreditCatalogue = {
    mode,
    enabled: available,
    message: available
      ? "Some bundles may be unavailable for the current payment options."
      : "Credit purchases are currently unavailable. Please try again later.",
    bundles,
  };
  return {
    mode,
    secret,
    token,
    businessId,
    origin,
    channels,
    credentialsReady,
    catalogue,
  };
}
