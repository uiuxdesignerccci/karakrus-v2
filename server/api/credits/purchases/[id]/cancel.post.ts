import { getRouterParam, setHeader } from "h3";
import { defineApiHandler } from "../../../../utils/api";
import { notificationPlayer } from "../../../../utils/notifications";
import { cancelPurchase } from "../../../../utils/creditPurchases";

export default defineApiHandler((event) => {
  setHeader(event, "Cache-Control", "no-store");
  return cancelPurchase(
    getRouterParam(event, "id") || "",
    notificationPlayer(event).id,
  );
}, "user");
