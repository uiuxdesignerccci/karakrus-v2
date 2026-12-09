import * as webpush from "web-push";
import type { PushSubscription } from "web-push";
import { ECDH } from "node:crypto";
import { fail } from "./errors.ts";

export function pushConfiguration() {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT;
  return publicKey && privateKey && subject
    ? { publicKey, privateKey, subject }
    : null;
}

export function validatePushSubscription(value: unknown): PushSubscription {
  const input = value as Partial<PushSubscription> | null;
  if (
    !input ||
    typeof input.endpoint !== "string" ||
    input.endpoint.length > 2048
  )
    fail("Invalid push subscription.");
  let url: URL;
  try {
    url = new URL(input.endpoint);
  } catch {
    fail("Invalid push endpoint.");
  }
  // Only established push services receive outbound requests; HTTPS requests do not follow redirects.
  const allowed = [
    "fcm.googleapis.com",
    "updates.push.services.mozilla.com",
    "web.push.apple.com",
  ];
  if (
    url.protocol !== "https:" ||
    url.port ||
    url.username ||
    url.password ||
    url.hash ||
    !(
      allowed.includes(url.hostname) ||
      url.hostname.endsWith(".notify.windows.com")
    )
  )
    fail("Unsupported push service.");
  const keys = input.keys;
  if (
    !keys ||
    typeof keys.p256dh !== "string" ||
    typeof keys.auth !== "string" ||
    !/^[A-Za-z0-9_-]{87}$/.test(keys.p256dh) ||
    !/^[A-Za-z0-9_-]{22}$/.test(keys.auth)
  )
    fail("Invalid push subscription keys.");
  try {
    ECDH.convertKey(Buffer.from(keys.p256dh, "base64url"), "prime256v1");
  } catch {
    fail("Invalid push subscription keys.");
  }
  return { endpoint: url.href, keys: { p256dh: keys.p256dh, auth: keys.auth } };
}

export function privatePushPayload(notificationId: number) {
  return JSON.stringify({
    title: "Kara Krus",
    body: "You have a new Kara Krus notification.",
    tag: `kk-notification-${notificationId}`,
    url: "/notifications",
  });
}

export function pushFailure(status: number | undefined, attempts: number) {
  if (status === 404 || status === 410) return "expired";
  if (attempts >= 5 || (status !== undefined && status !== 429 && status < 500))
    return "discard";
  return "retry";
}

export function sendPrivatePush(
  subscription: PushSubscription,
  notificationId: number,
) {
  const vapidDetails = pushConfiguration();
  if (!vapidDetails) throw new Error("Push is not configured.");
  return webpush.sendNotification(
    subscription,
    privatePushPayload(notificationId),
    {
      vapidDetails,
      TTL: 3600,
      timeout: 10000,
    },
  );
}
