import { defineApiHandler, readJson } from "../../utils/api";
import { notificationPlayer } from "../../utils/notifications";
import { createPurchase } from "../../utils/creditPurchases";
import { throttle } from "../../utils/auth";
import { fail } from "../../utils/errors";

export default defineApiHandler(async (event) => {
  const user = notificationPlayer(event);
  throttle(event, `credit-purchase:${user.id}`, 30);
  const body = await readJson<{
    bundleId: string;
    requestId: string;
    quote: string;
  }>(event);
  if (
    typeof body.bundleId !== "string" ||
    !/^\d{3,5}$/.test(body.bundleId) ||
    typeof body.requestId !== "string" ||
    !/^[a-zA-Z0-9-]{16,64}$/.test(body.requestId) ||
    typeof body.quote !== "string" ||
    !/^[a-f0-9]{64}$/.test(body.quote)
  )
    fail("Refresh the bundles and choose a valid bundle.");
  return createPurchase(user, body);
}, "user");
