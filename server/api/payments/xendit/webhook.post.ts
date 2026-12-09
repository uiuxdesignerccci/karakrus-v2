import { getHeader } from "h3";
import { timingSafeEqual } from "node:crypto";
import { defineApiHandler, readJson } from "../../../utils/api";
import { creditConfiguration } from "../../../utils/creditConfig";
import { paymentWebhook } from "../../../utils/creditPurchases";
import { fail } from "../../../utils/errors";

export default defineApiHandler(async (event) => {
  const config = creditConfiguration();
  const supplied = Buffer.from(getHeader(event, "x-callback-token") || "");
  const expected = Buffer.from(config.token);
  if (!config.credentialsReady)
    fail("Payment notifications are unavailable.", 503);
  if (
    !expected.length ||
    supplied.length !== expected.length ||
    !timingSafeEqual(supplied, expected)
  )
    fail("Invalid payment notification token.", 401);
  await paymentWebhook(await readJson<Record<string, unknown>>(event));
  return { received: true };
});
