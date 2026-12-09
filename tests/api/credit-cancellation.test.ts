import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type {
  CreditCatalogue,
  CreditPurchase,
} from "../../shared/types/credits.ts";
import type { XenditSession } from "../../server/utils/xendit.ts";
import { Database } from "../../server/database/index.ts";
import { startTestServer } from "../helpers/server.ts";
import { postgresDatabase } from "../helpers/postgres.ts";
import { startXenditMock } from "../helpers/xendit.ts";

for (const backend of ["sqlite", "postgres"]) {
  test(
    `${backend}: owned checkout cancellation and payment races`,
    {
      skip: backend === "postgres" && !process.env.TEST_DATABASE_URL,
      timeout: 90000,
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
        headers = {},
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
      const userId = (await db.get<{ id: number }>(
        "SELECT id FROM users WHERE username='player_zero'",
      ))!.id;
      const balance = async () =>
        (await db.get<{ balance: number }>(
          "SELECT balance FROM users WHERE id=?",
          userId,
        ))!.balance;
      const catalogue = (await call("/credits/bundles"))
        .data as CreditCatalogue;
      async function create() {
        const result = await call("/credits/purchases", player.cookie, {
          bundleId: "100",
          quote: catalogue.bundles[0]!.quote,
          requestId: randomUUID(),
        });
        assert.equal(result.status, 200, JSON.stringify(result.data));
        const purchase = result.data as CreditPurchase;
        const session = [...mock.sessions.values()].find(
          (s) => s.reference_id === purchase.id,
        )!;
        return { purchase, session };
      }
      const cancel = (id: string, cookie = player.cookie, headers = {}) =>
        call(`/credits/purchases/${id}/cancel`, cookie, {}, headers);
      const read = async (id: string) =>
        (await call(`/credits/purchases/${id}`, player.cookie))
          .data as CreditPurchase;
      const webhook = (session: XenditSession) =>
        call(
          "/payments/xendit/webhook",
          "",
          {
            event: "payment_session.completed",
            business_id: "test-merchant",
            data: { payment_session_id: session.payment_session_id },
          },
          { "x-callback-token": "test-callback-token" },
        );

      await t.test(
        "only the owner can stop a checkout; cancellation is audited once and preserves history",
        async () => {
          const { purchase, session } = await create();
          const before = mock.cancellations.length;
          assert.equal((await cancel(purchase.id, "")).status, 401);
          assert.equal((await cancel(purchase.id, other.cookie)).status, 404);
          assert.equal(
            (
              await cancel(purchase.id, admin.cookie, {
                "X-KK-Portal": "admin",
              })
            ).status,
            403,
          );
          assert.equal(
            (
              await cancel(purchase.id, player.cookie, {
                Origin: "https://other.invalid",
              })
            ).status,
            403,
          );
          assert.equal(mock.cancellations.length, before);
          const results = await Promise.all([
            cancel(purchase.id),
            cancel(purchase.id),
          ]);
          for (const result of results) {
            assert.equal(result.status, 200, JSON.stringify(result.data));
            assert.equal(result.data.status, "canceled");
            assert.equal(result.data.checkoutUrl, null);
          }
          assert.equal(session.status, "CANCELED");
          const calls = mock.cancellations.length;
          assert.equal((await cancel(purchase.id)).data.status, "canceled");
          assert.equal(mock.cancellations.length, calls);
          assert.equal(
            (await call("/credits/purchases", player.cookie)).data.purchases
              .length,
            0,
          );
          assert.equal(
            (await call("/credits/purchases/history", player.cookie)).data
              .purchases[0].id,
            purchase.id,
          );
          assert.equal(
            (await db.get<{ n: number }>(
              "SELECT COUNT(*) n FROM audit WHERE action=?",
              `Credit checkout ${purchase.id} canceled for Player #${userId}`,
            ))!.n,
            1,
          );
          assert.equal(await balance(), 0);
          assert.equal(
            (await db.get<{ n: number }>(
              "SELECT COUNT(*) n FROM credit_receipts",
            ))!.n,
            0,
          );

          for (const stale of ["ACTIVE", "COMPLETED"]) {
            session.status = stale;
            assert.equal((await webhook(session)).status, 200);
            assert.equal((await read(purchase.id)).status, "canceled");
            assert.equal((await read(purchase.id)).checkoutUrl, null);
          }
          mock.complete(session);
          await Promise.all([
            webhook(session),
            webhook(session),
            cancel(purchase.id),
          ]);
          assert.equal((await read(purchase.id)).status, "paid");
          assert.equal(await balance(), 10000);
          assert.equal((await cancel(purchase.id)).data.status, "paid");
          session.status = "ACTIVE";
          await webhook(session);
          assert.equal((await read(purchase.id)).status, "paid");
          assert.equal(await balance(), 10000);
          assert.equal(
            (await db.get<{ n: number }>(
              "SELECT COUNT(*) n FROM credit_receipts WHERE purchase_id=?",
              purchase.id,
            ))!.n,
            1,
          );
          assert.equal(
            (await db.get<{ n: number }>(
              "SELECT COUNT(*) n FROM player_notifications WHERE event_key=?",
              `purchase:${purchase.id}`,
            ))!.n,
            1,
          );
        },
      );

      await t.test(
        "lost responses, disconnections and timeouts recover authoritative cancellation",
        async () => {
          for (const result of ["unknown", "disconnect", "timeout"] as const) {
            const { purchase } = await create();
            mock.control.cancelResult = result;
            const stopped = await cancel(purchase.id);
            assert.equal(stopped.status, 200, JSON.stringify(stopped.data));
            assert.equal(stopped.data.status, "canceled");
          }
          assert.equal(await balance(), 10000);
        },
      );

      await t.test(
        "provider failures never claim cancellation and can be retried",
        async () => {
          const { purchase, session } = await create();
          mock.control.cancelResult = "reject";
          const rejected = await cancel(purchase.id);
          assert.equal(rejected.status, 503);
          assert.match(rejected.data.error, /couldn’t confirm/);
          assert.equal((await read(purchase.id)).status, "pending");
          assert.equal(session.status, "ACTIVE");
          mock.control.sessionReadFailure = true;
          const calls = mock.cancellations.length;
          assert.equal((await cancel(purchase.id)).status, 503);
          assert.equal(mock.cancellations.length, calls);
          mock.control.sessionReadFailure = false;
          mock.control.cancelResult = "unknown";
          mock.control.onCancel = async () => {
            mock.control.sessionReadFailure = true;
          };
          assert.equal((await cancel(purchase.id)).status, 503);
          assert.equal((await read(purchase.id)).status, "pending");
          mock.control.sessionReadFailure = false;
          mock.control.onCancel = undefined;
          assert.equal((await cancel(purchase.id)).data.status, "canceled");
          assert.equal(mock.cancellations.length, calls + 1);
          assert.equal(
            (await db.get<{ n: number }>(
              "SELECT COUNT(*) n FROM audit WHERE action=?",
              `Credit checkout ${purchase.id} canceled for Player #${userId}`,
            ))!.n,
            1,
          );
        },
      );

      await t.test(
        "payments completing before or during cancellation are credited exactly once",
        async () => {
          const before = await create();
          mock.complete(before.session);
          const calls = mock.cancellations.length;
          assert.equal((await cancel(before.purchase.id)).data.status, "paid");
          assert.equal(mock.cancellations.length, calls);
          const during = await create();
          mock.control.onCancel = async (session) => {
            mock.complete(session);
            assert.equal((await webhook(session)).status, 200);
          };
          assert.equal((await cancel(during.purchase.id)).data.status, "paid");
          mock.control.onCancel = undefined;
          await Promise.all([webhook(before.session), webhook(during.session)]);
          assert.equal(await balance(), 30000);
          assert.equal(
            (await db.get<{ n: number }>(
              "SELECT COUNT(*) n FROM credit_receipts",
            ))!.n,
            3,
          );
          const processing = await create();
          mock.control.onCancel = async (session) => {
            mock.complete(session, { status: "PENDING", captures: [] });
          };
          assert.equal(
            (await cancel(processing.purchase.id)).data.status,
            "confirming",
          );
          mock.control.onCancel = undefined;
          assert.equal(await balance(), 30000);
        },
      );

      await t.test(
        "environment, session identity and local status are validated before provider mutation",
        async () => {
          const { purchase, session } = await create();
          const calls = mock.cancellations.length;
          await db.run(
            "UPDATE credit_purchases SET business_id='other-merchant' WHERE id=?",
            purchase.id,
          );
          assert.equal((await cancel(purchase.id)).status, 403);
          await db.run(
            "UPDATE credit_purchases SET business_id='test-merchant',mode='live' WHERE id=?",
            purchase.id,
          );
          assert.equal((await cancel(purchase.id)).status, 403);
          await db.run(
            "UPDATE credit_purchases SET mode='test' WHERE id=?",
            purchase.id,
          );
          for (const status of ["creating", "confirming", "review", "failed"]) {
            await db.run(
              "UPDATE credit_purchases SET status=? WHERE id=?",
              status,
              purchase.id,
            );
            assert.equal((await cancel(purchase.id)).status, 409);
          }
          await db.run(
            "UPDATE credit_purchases SET status='pending' WHERE id=?",
            purchase.id,
          );
          session.reference_id = "someone-elses-purchase";
          const mismatched = await cancel(purchase.id);
          assert.equal(mismatched.status, 200);
          assert.equal(mismatched.data.status, "review");
          assert.equal(mock.cancellations.length, calls);
          const expired = await create();
          expired.session.status = "EXPIRED";
          assert.equal(
            (await cancel(expired.purchase.id)).data.status,
            "expired",
          );
          assert.equal(
            (await cancel(expired.purchase.id)).data.status,
            "expired",
          );
          expired.session.status = "ACTIVE";
          await webhook(expired.session);
          assert.equal((await read(expired.purchase.id)).status, "expired");
        },
      );

      await t.test(
        "existing checkout can be stopped with new purchases disabled",
        async () => {
          const { purchase } = await create();
          const directory = server.dataDir;
          await server.stop(false);
          server = await startTestServer(directory, url, {
            ...mock.env,
            XENDIT_PURCHASES_ENABLED: "false",
          });
          assert.equal((await cancel(purchase.id)).data.status, "canceled");
          assert.equal(await balance(), 30000);
        },
      );
    },
  );
}
