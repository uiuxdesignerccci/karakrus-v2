import { setHeader } from "h3";
import { defineApiHandler } from "../../utils/api";
import { notificationPlayer } from "../../utils/notifications";
import { activePurchases } from "../../utils/creditPurchases";

export default defineApiHandler(async (event) => {
  setHeader(event, "Cache-Control", "no-store");
  return { purchases: await activePurchases(notificationPlayer(event).id) };
}, "user");
