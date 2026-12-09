import { randomUUID } from "node:crypto";
import { defineApiHandler, readJson } from "../../utils/api";
import { notificationPlayer } from "../../utils/notifications";
import { getForUpdate, run, transaction, get } from "../../utils/db";
import { fail } from "../../utils/errors";
import { digest } from "../../utils/security";
import {
  pushConfiguration,
  validatePushSubscription,
} from "../../utils/pushTransport";

export default defineApiHandler(async (event) => {
  const user = notificationPlayer(event);
  if (!pushConfiguration())
    fail("Browser notifications are not configured yet.", 503);
  const subscription = validatePushSubscription(await readJson(event));
  await transaction(async () => {
    // Serialize against logout/replacement, which locks the same account.
    await getForUpdate("SELECT id FROM users WHERE id=?", user.id);
    const session = await get<{ id: string }>(
      "SELECT id FROM sessions WHERE token=? AND user_id=? AND expires>?",
      digest(event.context.sessionToken!),
      user.id,
      Date.now(),
    );
    if (!session) fail("Please sign in to continue.", 401);
    const existing = await get<{
      user_id: number;
      session_id: string;
      p256dh: string;
      auth: string;
    }>(
      "SELECT user_id,session_id,p256dh,auth FROM push_subscriptions WHERE endpoint=?",
      subscription.endpoint,
    );
    if (
      existing &&
      (existing.user_id !== user.id || existing.session_id !== session.id)
    )
      fail(
        "Disable browser notifications before connecting a different account.",
        409,
      );
    if (
      existing &&
      (existing.p256dh !== subscription.keys.p256dh ||
        existing.auth !== subscription.keys.auth)
    )
      await run(
        "DELETE FROM push_subscriptions WHERE endpoint=? AND user_id=?",
        subscription.endpoint,
        user.id,
      );
    if (
      !existing &&
      (await get<{ n: number }>(
        "SELECT COUNT(*) n FROM push_subscriptions WHERE user_id=?",
        user.id,
      ))!.n >= 10
    )
      fail(
        "Too many browser subscriptions. Disable one before adding another.",
        409,
      );
    await run(
      `INSERT INTO push_subscriptions(id,user_id,session_id,endpoint,p256dh,auth) VALUES(?,?,?,?,?,?)
      ON CONFLICT(endpoint) DO NOTHING`,
      randomUUID(),
      user.id,
      session.id,
      subscription.endpoint,
      subscription.keys.p256dh,
      subscription.keys.auth,
    );
  });
  return { ok: true };
}, "user");
