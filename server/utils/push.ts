import { all, getForUpdate, run, transaction } from "./db";
import {
  pushConfiguration,
  pushFailure,
  sendPrivatePush,
} from "./pushTransport";

interface Delivery {
  notification_id: number;
  subscription_id: string;
  attempts: number;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export async function deliverPushBatch(send = sendPrivatePush) {
  if (!pushConfiguration()) return;
  const due = await all<Delivery>(
    `SELECT d.*,p.endpoint,p.p256dh,p.auth FROM push_deliveries d
     JOIN push_subscriptions p ON p.id=d.subscription_id
     JOIN sessions s ON s.id=p.session_id AND s.user_id=p.user_id
     JOIN users u ON u.id=p.user_id
     WHERE d.next_attempt<=? AND s.expires>? AND u.active=1 AND u.verified=1
     ORDER BY d.next_attempt LIMIT 10`,
    Date.now(),
    Date.now(),
  );
  await Promise.all(
    due.map(async (delivery) => {
      // Reserve before network I/O. A crash leaves a durable lease for the next worker tick.
      const claimed = await transaction(async () => {
        const row = await getForUpdate<{ attempts: number }>(
          "SELECT attempts FROM push_deliveries WHERE notification_id=? AND subscription_id=? AND next_attempt<=?",
          delivery.notification_id,
          delivery.subscription_id,
          Date.now(),
        );
        if (!row) return false;
        await run(
          "UPDATE push_deliveries SET attempts=attempts+1,next_attempt=? WHERE notification_id=? AND subscription_id=?",
          Date.now() + 60000,
          delivery.notification_id,
          delivery.subscription_id,
        );
        return true;
      });
      if (!claimed) return;
      try {
        await send(
          {
            endpoint: delivery.endpoint,
            keys: { p256dh: delivery.p256dh, auth: delivery.auth },
          },
          delivery.notification_id,
        );
        await run(
          "DELETE FROM push_deliveries WHERE notification_id=? AND subscription_id=?",
          delivery.notification_id,
          delivery.subscription_id,
        );
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        const action = pushFailure(status, delivery.attempts + 1);
        if (action === "expired") {
          await run(
            "DELETE FROM push_subscriptions WHERE id=?",
            delivery.subscription_id,
          );
        } else if (action === "discard") {
          await run(
            "DELETE FROM push_deliveries WHERE notification_id=? AND subscription_id=?",
            delivery.notification_id,
            delivery.subscription_id,
          );
        } else {
          await run(
            "UPDATE push_deliveries SET next_attempt=? WHERE notification_id=? AND subscription_id=?",
            Date.now() + 30000 * 2 ** delivery.attempts,
            delivery.notification_id,
            delivery.subscription_id,
          );
        }
        // Errors may contain subscription secrets; log only status and disposition.
        console.warn(`Push delivery ${action}; status ${status ?? "network"}.`);
      }
    }),
  );
}
