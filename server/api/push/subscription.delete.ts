import { defineApiHandler, readJson } from "../../utils/api";
import { notificationPlayer } from "../../utils/notifications";
import { run } from "../../utils/db";
import { fail } from "../../utils/errors";

export default defineApiHandler(async (event) => {
  const user = notificationPlayer(event);
  const { endpoint } = await readJson<{ endpoint: string }>(event);
  if (typeof endpoint !== "string" || endpoint.length > 2048)
    fail("Invalid push subscription.");
  await run(
    "DELETE FROM push_subscriptions WHERE endpoint=? AND user_id=?",
    endpoint,
    user.id,
  );
  return { ok: true };
}, "user");
