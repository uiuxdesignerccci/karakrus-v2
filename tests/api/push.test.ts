import { test } from "node:test";
import assert from "node:assert/strict";
import { createECDH, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { generateVAPIDKeys } from "web-push";
import {
  privatePushPayload,
  pushFailure,
  validatePushSubscription,
} from "../../server/utils/pushTransport.ts";
import { Database } from "../../server/database/index.ts";
import { runInNewContext } from "node:vm";

test("push validates provider URLs and keys and never includes personal details", () => {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const keys = {
    p256dh: ecdh.getPublicKey().toString("base64url"),
    auth: randomBytes(16).toString("base64url"),
  };
  for (const endpoint of [
    "https://fcm.googleapis.com/fcm/send/example",
    "https://updates.push.services.mozilla.com/wpush/v2/example",
    "https://web.push.apple.com/example",
    "https://example.notify.windows.com/example",
  ])
    assert.equal(
      validatePushSubscription({ endpoint, keys }).endpoint,
      endpoint,
    );
  for (const endpoint of [
    "http://fcm.googleapis.com/push",
    "https://localhost/push",
    "https://127.0.0.1/push",
    "https://[::1]/push",
    "https://169.254.169.254/",
    "https://fcm.googleapis.com.attacker.test/",
    "https://user:password@fcm.googleapis.com/",
    "https://fcm.googleapis.com:444/",
    "https://web.push.apple.com/#token",
    "https://attacker.test/",
  ])
    assert.throws(() => validatePushSubscription({ endpoint, keys }));
  for (const badKeys of [
    null,
    {},
    { ...keys, auth: "no" },
    { ...keys, p256dh: "a".repeat(87) },
  ])
    assert.throws(() =>
      validatePushSubscription({
        endpoint: "https://fcm.googleapis.com/push",
        keys: badKeys,
      }),
    );
  assert.deepEqual(JSON.parse(privatePushPayload(42)), {
    title: "Kara Krus",
    body: "You have a new Kara Krus notification.",
    tag: "kk-notification-42",
    url: "/notifications",
  });
  assert.equal(pushFailure(410, 1), "expired");
  assert.equal(pushFailure(404, 1), "expired");
  assert.equal(pushFailure(400, 1), "discard");
  assert.equal(pushFailure(429, 1), "retry");
  assert.equal(pushFailure(503, 1), "retry");
  assert.equal(pushFailure(undefined, 1), "retry");
  assert.equal(pushFailure(503, 5), "discard");
});

test("service worker ignores sensitive or external payload fields and opens only the inbox", async () => {
  const handlers: Record<string, (event: any) => void> = {};
  const shown: any[] = [];
  const navigated: string[] = [];
  let focused = false;
  const client = {
    url: "https://kara.example/lobby",
    navigate: async (url: string) => {
      navigated.push(url);
      return client;
    },
    focus: async () => {
      focused = true;
    },
  };
  runInNewContext(readFileSync("public/notifications-sw.js", "utf8"), {
    URL,
    self: {
      addEventListener: (kind: string, handler: (event: any) => void) => {
        handlers[kind] = handler;
      },
      location: { origin: "https://kara.example" },
      registration: {
        showNotification: async (title: string, options: any) => {
          shown.push({ title, ...options });
        },
      },
      clients: {
        matchAll: async () => [client],
        openWindow: async (url: string) => {
          navigated.push(url);
        },
      },
    },
  });
  let pending: Promise<unknown> | undefined;
  handlers.push!({
    data: {
      json: () => ({
        title: "Sensitive result",
        body: "12345 coins",
        url: "https://attacker.test",
        tag: "kk-notification-12",
      }),
    },
    waitUntil: (promise: Promise<unknown>) => {
      pending = promise;
    },
  });
  await pending;
  assert.equal(shown[0].title, "Kara Krus");
  assert.equal(shown[0].body, "You have a new Kara Krus notification.");
  assert.equal(shown[0].tag, "kk-notification-12");
  assert.ok(!JSON.stringify(shown).includes("Sensitive"));
  assert.ok(!JSON.stringify(shown).includes("12345"));
  handlers.notificationclick!({
    notification: { close() {}, data: { url: "https://attacker.test" } },
    waitUntil: (promise: Promise<unknown>) => {
      pending = promise;
    },
  });
  await pending;
  assert.deepEqual(navigated, ["https://kara.example/notifications"]);
  assert.equal(focused, true);
});

test("durable push worker retries, honors leases, cleans endpoints, and isolates failed transactions", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "kara-push-worker-"));
  const bundle = join(directory, "worker.mjs");
  const previous = { ...process.env };
  const keys = generateVAPIDKeys();
  Object.assign(process.env, {
    NODE_ENV: "test",
    DATABASE_URL: "",
    DATA_DIR: directory,
    VAPID_PUBLIC_KEY: keys.publicKey,
    VAPID_PRIVATE_KEY: keys.privateKey,
    VAPID_SUBJECT: "mailto:push@example.com",
  });
  await build({
    stdin: {
      contents:
        'export { deliverPushBatch } from "./server/utils/push"; export { db, transaction, run, get } from "./server/utils/db"; export { notifyPlayers } from "./server/utils/notifications";',
      resolveDir: resolve("."),
    },
    outfile: bundle,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node24",
    external: ["pg-native"],
    banner: {
      js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);',
    },
  });
  const runtime = await import(pathToFileURL(bundle).href);
  t.after(async () => {
    await runtime.db.close();
    process.env = previous;
    rmSync(directory, { recursive: true, force: true });
  });
  const player = await runtime.get(
    "SELECT id FROM users WHERE username='player'",
  );
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  await runtime.run(
    "INSERT INTO sessions(token,user_id,id,expires) VALUES('worker-token',?,'worker-session',?)",
    player.id,
    Date.now() + 86400000,
  );
  async function subscribe() {
    await runtime.run(
      "INSERT INTO push_subscriptions(id,user_id,session_id,endpoint,p256dh,auth) VALUES('worker-sub',?,'worker-session','https://fcm.googleapis.com/fcm/send/test',?,?)",
      player.id,
      ecdh.getPublicKey().toString("base64url"),
      randomBytes(16).toString("base64url"),
    );
  }
  await subscribe();
  const notify = (event_key: string) =>
    runtime.transaction(() =>
      runtime.notifyPlayers([player.id], {
        kind: "coins_received",
        title: "Sensitive coins",
        body: "12345 coins",
        event_key,
      }),
    );
  await notify("committed");
  await notify("committed");
  assert.equal(
    (await runtime.get("SELECT COUNT(*) n FROM push_deliveries")).n,
    1,
  );
  await assert.rejects(
    runtime.transaction(async () => {
      await runtime.notifyPlayers([player.id], {
        kind: "coins_received",
        title: "Rolled back",
        body: "Hidden",
        event_key: "rolled-back",
      });
      throw new Error("rollback");
    }),
    /rollback/,
  );
  assert.equal(
    (await runtime.get("SELECT COUNT(*) n FROM player_notifications")).n,
    1,
  );
  await runtime.deliverPushBatch(async () => {
    throw Object.assign(new Error("secret endpoint must not be logged"), {
      statusCode: 503,
    });
  });
  const retry = await runtime.get("SELECT * FROM push_deliveries");
  assert.equal(retry.attempts, 1);
  assert.ok(retry.next_attempt > Date.now());
  let sends = 0;
  const success = async () => {
    sends++;
    return { statusCode: 201, body: "", headers: {} };
  };
  await runtime.deliverPushBatch(success);
  assert.equal(sends, 0);
  // A fresh DB connection sees queued work, including its crash-recovery lease.
  const reopened = new Database({ file: join(directory, "game.sqlite") });
  assert.equal(
    (await reopened.get<{ attempts: number }>(
      "SELECT attempts FROM push_deliveries",
    ))!.attempts,
    1,
  );
  await reopened.close();
  await runtime.run("UPDATE push_deliveries SET next_attempt=0");
  await Promise.all([
    runtime.deliverPushBatch(success),
    runtime.deliverPushBatch(success),
  ]);
  assert.equal(sends, 1);
  assert.equal(
    (await runtime.get("SELECT COUNT(*) n FROM push_deliveries")).n,
    0,
  );
  await notify("expired");
  await runtime.deliverPushBatch(async () => {
    throw Object.assign(new Error("expired"), { statusCode: 410 });
  });
  assert.equal(
    (await runtime.get("SELECT COUNT(*) n FROM push_subscriptions")).n,
    0,
  );
  assert.equal(
    (await runtime.get("SELECT COUNT(*) n FROM push_deliveries")).n,
    0,
  );
  await subscribe();
  await notify("bounded");
  await runtime.run("UPDATE push_deliveries SET attempts=4,next_attempt=0");
  await runtime.deliverPushBatch(async () => {
    throw Object.assign(new Error("busy"), { statusCode: 429 });
  });
  assert.equal(
    (await runtime.get("SELECT COUNT(*) n FROM push_deliveries")).n,
    0,
  );
  await notify("logout");
  await runtime.run("DELETE FROM sessions WHERE id='worker-session'");
  assert.equal(
    (await runtime.get("SELECT COUNT(*) n FROM push_subscriptions")).n,
    0,
  );
  assert.equal(
    (await runtime.get("SELECT COUNT(*) n FROM push_deliveries")).n,
    0,
  );
  await runtime.run("UPDATE users SET active=0 WHERE id=?", player.id);
  await notify("inactive-history");
  assert.ok(
    await runtime.get(
      "SELECT id FROM player_notifications WHERE event_key='inactive-history'",
    ),
  );
});
