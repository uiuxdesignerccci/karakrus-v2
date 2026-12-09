import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { creditConfiguration } from "../../server/utils/creditConfig.ts";
import { checkoutUrl } from "../../server/utils/xendit.ts";
import type {
  CreditCatalogue,
  CreditPurchase,
} from "../../shared/types/credits.ts";
import type { XenditSession } from "../../server/utils/xendit.ts";
import { Database } from "../../server/database/index.ts";
import { startTestServer } from "../helpers/server.ts";
import { postgresDatabase } from "../helpers/postgres.ts";
import { startXenditMock } from "../helpers/xendit.ts";

test("credit configuration fails closed, preserves exact fees and filters total-based limits", () => {
  const original = { ...process.env };
  const restore = (snapshot: NodeJS.ProcessEnv) => {
    for (const key of Object.keys(process.env))
      if (!(key in snapshot)) delete process.env[key];
    Object.assign(process.env, snapshot);
  };
  try {
    Object.assign(process.env, {
      NODE_ENV: "test",
      XENDIT_PURCHASES_ENABLED: "true",
      XENDIT_MODE: "test",
      CREDIT_WALLET_MODE: "demo",
      XENDIT_SECRET_KEY: "xnd_development_test",
      XENDIT_WEBHOOK_TOKEN: "token",
      XENDIT_BUSINESS_ID: "merchant",
      XENDIT_RETURN_ORIGIN: "https://kara.test",
      XENDIT_LIVE_APPROVED: "false",
      XENDIT_CHANNELS:
        '[{"code":"QRPH","min":100,"max":5000000,"customerFeeAllowed":true}]',
      XENDIT_BUNDLE_FEES:
        '{"100":"0.29","500":"1.001","1000":25,"5000":"25.00","10000":"0.00","50000":"0.01"}',
    });
    let config = creditConfiguration();
    assert.equal(config.catalogue.enabled, true);
    assert.equal(config.catalogue.bundles[0]!.fee, 29);
    assert.equal(config.catalogue.bundles[0]!.total, 10029);
    assert.equal(config.catalogue.bundles[1]!.available, false);
    assert.equal(config.catalogue.bundles[2]!.available, false);
    assert.equal(config.catalogue.bundles[4]!.available, true);
    assert.equal(config.catalogue.bundles[5]!.available, false);
    for (const change of [
      { CREDIT_WALLET_MODE: "live" },
      { XENDIT_MODE: "invalid" },
      { XENDIT_PURCHASES_ENABLED: "false" },
      { XENDIT_SECRET_KEY: "xnd_production_wrong" },
      { XENDIT_WEBHOOK_TOKEN: "" },
      {
        XENDIT_CHANNELS:
          '[{"code":"CARDS","min":100,"max":70000000,"customerFeeAllowed":false}]',
      },
      { XENDIT_CHANNELS: "invalid" },
      { XENDIT_RETURN_ORIGIN: "http://kara.test" },
    ]) {
      const snapshot = { ...process.env };
      Object.assign(process.env, change);
      assert.equal(
        creditConfiguration().catalogue.enabled,
        false,
        JSON.stringify(change),
      );
      restore(snapshot);
    }
    Object.assign(process.env, {
      XENDIT_MODE: "live",
      CREDIT_WALLET_MODE: "live",
      XENDIT_SECRET_KEY: "xnd_production_test",
    });
    assert.equal(creditConfiguration().catalogue.enabled, false);
    Object.assign(process.env, {
      NODE_ENV: "production",
      XENDIT_LIVE_APPROVED: "true",
    });
    assert.equal(creditConfiguration().catalogue.enabled, true);
    config = creditConfiguration();
    assert.equal(config.catalogue.mode, "live");
    assert.equal(JSON.stringify(config.catalogue).includes("xnd_"), false);
    assert.equal(
      checkoutUrl("https://dev.xen.to/example"),
      "https://dev.xen.to/example",
    );
    for (const url of [
      "javascript:alert(1)",
      "https://xendit.co.evil.test",
      "http://xen.to/test",
      "https://user@xen.to/test",
    ])
      assert.equal(checkoutUrl(url), null);
  } finally {
    restore(original);
  }
});

for (const backend of ["sqlite", "postgres"]) {
  test(
    `${backend}: hosted purchases, ownership, verified captures, races and recovery`,
    {
      skip: backend === "postgres" && !process.env.TEST_DATABASE_URL,
      timeout: 120000,
    },
    async (t) => {
      const mock = await startXenditMock();
      let server: Awaited<ReturnType<typeof startTestServer>>;
      let db: Database;
      const close = async () => {
        await server?.stop();
        await db?.close();
        await mock.stop();
      };
      const url =
        backend === "postgres" ? await postgresDatabase(t, close) : "";
      if (!url) t.after(close);
      server = await startTestServer(undefined, url, mock.env);
      db = new Database({ url, file: join(server.dataDir, "game.sqlite") });
      async function call(
        path: string,
        cookie = "",
        body?: object,
        headers: Record<string, string> = {},
      ) {
        const response = await fetch(server.url + "/api" + path, {
          method: body ? "POST" : "GET",
          headers: { "Content-Type": "application/json", cookie, ...headers },
          body: body ? JSON.stringify(body) : undefined,
        });
        return {
          status: response.status,
          data: await response.json(),
          cookie: response.headers.get("set-cookie")?.split(";")[0] || "",
        };
      }
      const player = await call("/login", "", {
        email: "player_zero@local.invalid",
        password: "MidnightPlayer123!",
      });
      assert.equal(player.status, 200, server.output());
      const other = await call("/login", "", {
        email: "player@local.invalid",
        password: "MidnightPlayer123!",
      });
      const admin = await call(
        "/login",
        "",
        { email: "admin@local.invalid", password: "MidnightAdmin123!" },
        { "X-KK-Portal": "admin" },
      );
      assert.equal(admin.status, 200);
      const userId = (await db.get<{ id: number }>(
        "SELECT id FROM users WHERE username='player_zero'",
      ))!.id;
      const balance = async () =>
        (await db.get<{ balance: number }>(
          "SELECT balance FROM users WHERE id=?",
          userId,
        ))!.balance;
      let catalogue: CreditCatalogue = (await call("/credits/bundles")).data;
      assert.deepEqual(
        catalogue.bundles.map((b) => b.credits),
        [100, 500, 1000, 5000, 10000, 50000],
      );
      const bundle = catalogue.bundles[2]!;
      const input = (bundleId = bundle.id) => ({
        bundleId,
        quote: catalogue.bundles.find((b) => b.id === bundleId)!.quote,
        requestId: randomUUID(),
      });
      const webhook = (session: XenditSession, headers = {}, body = {}) =>
        call(
          "/payments/xendit/webhook",
          "",
          {
            event: "payment_session.completed",
            business_id: "test-merchant",
            data: { payment_session_id: session.payment_session_id },
            ...body,
          },
          { "x-callback-token": "test-callback-token", ...headers },
        );
      const sessionFor = (purchase: CreditPurchase) =>
        [...mock.sessions.values()].find(
          (s) => s.reference_id === purchase.id,
        )!;
      async function create(bundleId = bundle.id) {
        const result = await call(
          "/credits/purchases",
          player.cookie,
          input(bundleId),
        );
        assert.equal(
          result.status,
          200,
          JSON.stringify(result.data) + server.output(),
        );
        return result.data as CreditPurchase;
      }

      assert.equal((await call("/credits/purchases", "", input())).status, 401);
      assert.equal(
        (
          await call("/credits/purchases", admin.cookie, input(), {
            "X-KK-Portal": "admin",
          })
        ).status,
        403,
      );
      assert.equal(
        (
          await call("/credits/purchases", player.cookie, {
            ...input(),
            quote: "0".repeat(64),
          })
        ).status,
        409,
      );
      assert.equal(
        (
          await call("/credits/purchases", player.cookie, {
            ...input(),
            bundleId: "999",
          })
        ).status,
        400,
      );
      await db.run("UPDATE users SET verified=0 WHERE id=?", userId);
      assert.equal(
        (await call("/credits/purchases", player.cookie, input())).status,
        403,
      );
      await db.run("UPDATE users SET verified=1 WHERE id=?", userId);

      const request = input();
      const created = await Promise.all(
        [1, 2].map(() =>
          call("/credits/purchases", player.cookie, {
            ...request,
            total: 1,
            credits: 900000,
          }),
        ),
      );
      assert.equal(created[0]!.data.id, created[1]!.data.id);
      assert.equal(
        mock.requests.length,
        1,
        JSON.stringify(created) + server.output(),
      );
      const purchase: CreditPurchase = created.find(
        (result) => result.data.checkoutUrl,
      )!.data;
      assert.equal(purchase.status, "pending");
      assert.equal(purchase.total, 102500);
      assert.equal(purchase.credits, 1000);
      assert.equal((await call("/credits/purchases")).status, 401);
      const active = await call("/credits/purchases", player.cookie);
      assert.equal(active.status, 200);
      assert.deepEqual(
        active.data.purchases.map((item: CreditPurchase) => item.id),
        [purchase.id],
      );
      assert.equal(
        JSON.stringify(active.data).includes("test-merchant"),
        false,
      );
      assert.deepEqual(
        (await call("/credits/purchases", other.cookie)).data.purchases,
        [],
      );
      assert.equal(
        (
          await call("/credits/purchases", admin.cookie, undefined, {
            "X-KK-Portal": "admin",
          })
        ).status,
        403,
      );
      assert.equal(mock.requests[0]!.amount, 1025);
      assert.equal(mock.requests[0]!.mode, "PAYMENT_LINK");
      assert.equal(
        mock.requests[0]!.success_return_url,
        `https://kara.test/buy-credits/${purchase.id}`,
      );
      assert.equal(
        (await call(`/credits/purchases/${purchase.id}`, other.cookie)).status,
        404,
      );
      assert.equal(
        (await call(`/credits/purchases/${purchase.id}`)).status,
        401,
      );
      assert.equal(await balance(), 0);
      const session = sessionFor(purchase);
      assert.equal(
        (await webhook(session, { "x-callback-token": "wrong" })).status,
        401,
      );
      assert.equal(
        (await webhook(session, {}, { business_id: "wrong" })).status,
        403,
      );
      assert.equal((await webhook(session)).status, 200);
      assert.equal(
        await balance(),
        0,
        "completed event alone cannot credit an active session",
      );
      const payment = mock.complete(session, {
        status: "AUTHORIZED",
        captures: [],
      });
      assert.equal((await webhook(session)).status, 200);
      assert.equal(await balance(), 0);
      payment.status = "FAILED";
      assert.equal((await webhook(session)).status, 200);
      assert.equal(await balance(), 0);
      payment.status = "SUCCEEDED";
      payment.captures = [
        { capture_id: "cptr-test", capture_amount: session.amount },
      ];
      await db.run(
        "UPDATE settings SET value='live' WHERE key='credit_wallet_mode'",
      );
      assert.equal(
        (await webhook(session)).status,
        403,
        "test collection must not credit a database bound to live funds",
      );
      assert.equal(await balance(), 0);
      await db.run(
        "UPDATE settings SET value='demo' WHERE key='credit_wallet_mode'",
      );
      const callbacks = await Promise.all(
        [1, 2, 3].map(() => webhook(session)),
      );
      callbacks.forEach((result) =>
        assert.equal(result.status, 200, server.output()),
      );
      assert.equal(await balance(), 100000);
      assert.deepEqual(
        (await call("/credits/purchases", player.cookie)).data.purchases,
        [],
      );
      assert.equal(
        (
          await call(
            `/credits/purchases/${purchase.id}?success=true`,
            player.cookie,
          )
        ).data.status,
        "paid",
      );
      assert.equal(
        (await db.get<{ n: number }>("SELECT COUNT(*) n FROM credit_receipts"))!
          .n,
        1,
      );
      assert.equal(
        (await db.get<{ n: number }>(
          "SELECT COUNT(*) n FROM player_notifications WHERE event_key=?",
          `purchase:${purchase.id}`,
        ))!.n,
        1,
      );

      await t.test(
        "mismatched amounts, currencies, channels and incomplete captures require review",
        async () => {
          for (const override of [
            { request_amount: 1 },
            { currency: "USD" },
            { business_id: "other-merchant" },
            { channel_code: "CARDS" },
            { captures: [{ capture_id: "partial", capture_amount: 1 }] },
          ]) {
            const item = await create("100");
            const s = sessionFor(item);
            mock.complete(s, override);
            assert.equal((await webhook(s)).status, 200);
            assert.equal(
              (await call(`/credits/purchases/${item.id}`, player.cookie)).data
                .status,
              "review",
            );
            assert.equal(await balance(), 100000);
          }
        },
      );

      await t.test(
        "payment IDs cannot be reused and balance overflow is held for review",
        async () => {
          const duplicate = await create("1000");
          const duplicateSession = sessionFor(duplicate);
          mock.complete(duplicateSession, { payment_id: payment.payment_id });
          assert.equal((await webhook(duplicateSession)).status, 200);
          assert.equal(
            (await call(`/credits/purchases/${duplicate.id}`, player.cookie))
              .data.status,
            "review",
          );
          assert.equal(await balance(), 100000);
          const overflow = await create("100");
          const overflowSession = sessionFor(overflow);
          mock.complete(overflowSession);
          await db.run(
            "UPDATE users SET balance=? WHERE id=?",
            Number.MAX_SAFE_INTEGER - 1,
            userId,
          );
          assert.equal((await webhook(overflowSession)).status, 200);
          assert.equal(
            (await call(`/credits/purchases/${overflow.id}`, player.cookie))
              .data.status,
            "review",
          );
          assert.equal(await balance(), Number.MAX_SAFE_INTEGER - 1);
          assert.equal(
            await db.get(
              "SELECT * FROM credit_receipts WHERE purchase_id=?",
              overflow.id,
            ),
            undefined,
          );
          await db.run("UPDATE users SET balance=100000 WHERE id=?", userId);
        },
      );

      await t.test(
        "late collection, callback before response, and simultaneous gameplay preserve balances",
        async () => {
          const expired = await create("100");
          const s = sessionFor(expired);
          s.status = "EXPIRED";
          await webhook(s);
          assert.equal(
            (await call(`/credits/purchases/${expired.id}`, player.cookie)).data
              .status,
            "expired",
          );
          mock.complete(s);
          await webhook(s);
          assert.equal(await balance(), 110000);
          mock.control.onCreate = async (early) => {
            mock.complete(early);
            assert.equal((await webhook(early)).status, 200);
          };
          const early = await create("100");
          mock.control.onCreate = undefined;
          assert.equal(early.status, "paid");
          assert.equal(await balance(), 120000);
          const betPurchase = await create("100");
          const betSession = sessionFor(betPurchase);
          mock.complete(betSession);
          await db.run(
            "UPDATE rooms SET status='betting',closes_at=?,round_number=1 WHERE id=1",
            Date.now() + 300000,
          );
          const [paid, bet] = await Promise.all([
            webhook(betSession),
            call("/rooms/1/bets", player.cookie, {
              side: "kara",
              amount: 1000,
            }),
          ]);
          assert.equal(paid.status, 200);
          assert.equal(bet.status, 201, JSON.stringify(bet));
          assert.equal(await balance(), 129000);
        },
      );

      await t.test(
        "uncertain creates are reused, recover by reference, and reject unsafe redirects",
        async () => {
          mock.control.result = "unknown";
          const unknownRequest = input("100");
          const unknown = (
            await call("/credits/purchases", player.cookie, unknownRequest)
          ).data as CreditPurchase;
          assert.equal(unknown.status, "confirming");
          const before = mock.requests.length;
          assert.equal(
            (await call("/credits/purchases", player.cookie, unknownRequest))
              .data.id,
            unknown.id,
          );
          assert.equal(mock.requests.length, before);
          mock.complete(sessionFor(unknown));
          await webhook(sessionFor(unknown));
          assert.equal(await balance(), 139000);
          mock.control.result = "unsafe-url";
          const unsafe = await create("100");
          assert.equal(unsafe.status, "review");
          assert.equal(unsafe.checkoutUrl, null);
          mock.control.result = "reject";
          assert.equal((await create("100")).status, "failed");
        },
      );

      await t.test(
        "reconciliation survives restart with new purchases disabled",
        async () => {
          const unresolved = await create("100");
          mock.complete(sessionFor(unresolved));
          await db.run(
            "UPDATE credit_purchases SET checked_at=0 WHERE id=?",
            unresolved.id,
          );
          const directory = server.dataDir;
          await server.stop(false);
          server = await startTestServer(directory, url, {
            ...mock.env,
            XENDIT_PURCHASES_ENABLED: "false",
          });
          catalogue = (await call("/credits/bundles")).data;
          assert.equal(catalogue.enabled, false);
          assert.equal(
            (await call("/credits/purchases", player.cookie, input("100")))
              .status,
            503,
          );
          for (
            let attempt = 0;
            attempt < 220 && (await balance()) !== 149000;
            attempt++
          )
            await delay(100);
          assert.equal(await balance(), 149000, server.output());
          assert.equal((await webhook(sessionFor(unresolved))).status, 200);
          assert.equal(await balance(), 149000);
          assert.equal(
            (await call(`/credits/purchases/${unresolved.id}`, player.cookie))
              .data.status,
            "paid",
          );
        },
      );
    },
  );
}
