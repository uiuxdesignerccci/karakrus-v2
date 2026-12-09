import { setHeader } from "h3";
import { defineApiHandler } from "../../utils/api";
import { notificationPlayer } from "../../utils/notifications";
import { pushConfiguration } from "../../utils/pushTransport";

export default defineApiHandler((event) => {
  notificationPlayer(event);
  setHeader(event, "Cache-Control", "private, no-store");
  const config = pushConfiguration();
  return { enabled: !!config, publicKey: config?.publicKey ?? null };
}, "user");
