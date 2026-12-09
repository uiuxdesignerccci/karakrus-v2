import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { Database } from "../../server/database/index.ts";
import { startTestServer } from "../helpers/server.ts";
import { postgresDatabase } from "../helpers/postgres.ts";
import { seedCreditHistory } from "../helpers/creditHistory.ts";
import { PURCHASE_STATUS_LABELS } from "../../shared/utils/credits.ts";
import {
  ADMIN_PERMISSIONS,
  OPERATOR_PERMISSIONS,
  staffHome,
  staffPageAllowed,
} from "../../shared/utils/permissions.ts";

test("payment permission requires an explicit grant and supports payment-only staff", () => {
  assert.equal(ADMIN_PERMISSIONS.includes("payments.view"), false);
  assert.equal(OPERATOR_PERMISSIONS.includes("payments.view"), false);
  const reviewer = { role: "admin", permissions: ["payments.view"] as const };
  const user = { ...reviewer, permissions: [...reviewer.permissions] };
  assert.equal(staffHome(user), "/admin/payments");
  assert.equal(staffPageAllowed("/admin/payments", user), true);
  assert.equal(
    staffPageAllowed("/admin/payments", {
      role: "admin",
      permissions: ["players.view"],
    }),
    false,
  );
});

for (const backend of ["sqlite", "postgres"]) {
  test(
    `${backend}: payment history ownership, permissions, filters and pagination`,
    { skip: backend === "postgres" && !process.env.TEST_DATABASE_URL },
    async (t) => {
      let server: Awaited<ReturnType<typeof startTestServer>>;
      let db: Database;
      const close = async () => {
        await server?.stop();
        await db?.close();
      };
      const url =
        backend === "postgres" ? await postgresDatabase(t, close) : "";
      if (!url) t.after(close);
      server = await startTestServer(undefined, url);
      db = new Database({ url, file: join(server.dataDir, "game.sqlite") });
      async function call(
        path: string,
        cookie = "",
        body?: object,
        portal = "player",
        method = body ? "POST" : "GET",
      ) {
        const response = await fetch(server.url + "/api" + path, {
          method,
          headers: {
            "Content-Type": "application/json",
            "X-KK-Portal": portal,
            cookie,
          },
          body: body ? JSON.stringify(body) : undefined,
        });
        const data = await response.json();
        assert.notEqual(
          response.status,
          500,
          JSON.stringify(data) + server.output(),
        );
        return {
          status: response.status,
          data,
          headers: response.headers,
          cookie: response.headers.get("set-cookie")?.split(";")[0] || "",
        };
      }
      const login = (
        email: string,
        portal = "player",
        password = "MidnightPlayer123!",
      ) => call("/login", "", { email, password }, portal);
      const player = (await login("player_zero@local.invalid")).cookie;
      const other = (await login("player@local.invalid")).cookie;
      const root = (
        await login("admin@local.invalid", "admin", "MidnightAdmin123!")
      ).cookie;
      const playerPath = "/credits/purchases/history";
      const adminPath = "/admin/credits/purchases";
      assert.equal((await call(playerPath)).status, 401);
      assert.equal((await call(adminPath)).status, 401);
      assert.equal((await call(adminPath, player)).status, 403);
      assert.equal(
        (await call(playerPath, root, undefined, "admin")).status,
        403,
      );
      assert.equal((await call(playerPath, player)).data.total, 0);
      const { fixtures, playerId, otherId, start } =
        await seedCreditHistory(db);
      const mine = fixtures.filter((item) => item.userId === playerId);
      const first = await call(playerPath, player);
      assert.equal(first.data.total, mine.length);
      assert.equal(first.data.page, 1);
      assert.equal(first.data.pageSize, 10);
      assert.equal(first.data.purchases.length, 10);
      assert.match(first.headers.get("cache-control")!, /no-store/);
      const exposed = JSON.stringify(first.data);
      for (const forbidden of [
        "business_id",
        "private-history-merchant",
        "allowed_channels",
        "request_id",
        "checkoutUrl",
        "player@local.invalid",
        '"player":',
      ])
        assert.equal(exposed.includes(forbidden), false, forbidden);
      const all = [];
      for (let page = 1; page <= 3; page++)
        all.push(
          ...(await call(`${playerPath}?page=${page}`, player)).data.purchases,
        );
      assert.deepEqual(
        all.map((item) => item.id),
        [...mine]
          .sort((a, b) => b.created - a.created || b.id.localeCompare(a.id))
          .map((item) => item.id),
      );
      assert.equal(new Set(all.map((item) => item.id)).size, mine.length);
      assert.deepEqual(
        (await call(`${playerPath}?page=99`, player)).data.purchases,
        [],
      );
      assert.equal((await call(playerPath, other)).data.total, 1);
      assert.equal(
        (await call(`${playerPath}?user_id=${otherId}`, player)).data.total,
        mine.length,
      );
      for (const status of Object.keys(PURCHASE_STATUS_LABELS)) {
        const response = await call(`${playerPath}?status=${status}`, player);
        assert.equal(
          response.data.total,
          mine.filter((item) => item.status === status).length,
        );
        assert.ok(
          response.data.purchases.every((item) => item.status === status),
        );
      }
      const target = mine[4]!;
      assert.equal(
        (
          await call(
            `${playerPath}?search=${target.id.toUpperCase().slice(0, 18)}`,
            player,
          )
        ).data.purchases[0].id,
        target.id,
      );
      for (const search of ["%", "_", "\\", "' OR 1=1 --"])
        assert.equal(
          (
            await call(
              `${playerPath}?search=${encodeURIComponent(search)}`,
              player,
            )
          ).data.total,
          0,
        );
      const combined = await call(
        `${playerPath}?status=pending&bundle_id=500&mode=test&from=2026-12-08&to=2026-12-08`,
        player,
      );
      assert.equal(
        combined.data.total,
        mine.filter(
          (item) =>
            item.status === "pending" &&
            item.bundleId === "500" &&
            item.mode === "test" &&
            item.created >= start &&
            item.created < start + 86400000,
        ).length,
      );
      const dated = await call(
        `${playerPath}?from=2026-12-08&to=2026-12-08`,
        player,
      );
      assert.equal(dated.data.total, 25);
      assert.ok(
        dated.data.purchases.every(
          (item) => item.created >= start && item.created < start + 86400000,
        ),
      );
      const totals = await call(adminPath, root, undefined, "admin");
      assert.equal(totals.data.total, fixtures.length);
      assert.equal("checkoutUrl" in totals.data.purchases[0], false);
      assert.ok(
        totals.data.purchases.every(
          (item) => item.player.id && item.player.name && item.player.email,
        ),
      );
      for (const search of ["PLAYER_ZERO@LOCAL.INVALID", "Sam Reyes"]) {
        assert.equal(
          (
            await call(
              `${adminPath}?search=${encodeURIComponent(search)}`,
              root,
              undefined,
              "admin",
            )
          ).data.total,
          mine.length,
        );
      }
      for (const query of [
        "status=bad",
        "status=toString",
        "mode=bad",
        "bundle_id=25",
        "page=0",
        "page=-1",
        "page=1.5",
        "page=1e2",
        "page=9007199254740991",
        "from=2026-02-30",
        "to=not-date",
        "from=2026-12-09&to=2026-12-08",
        "status=paid&status=pending",
        "page=1&page=2",
        "search=" + "a".repeat(101),
      ]) {
        assert.equal(
          (await call(`${playerPath}?${query}`, player)).status,
          400,
          query,
        );
        assert.equal(
          (await call(`${adminPath}?${query}`, root, undefined, "admin"))
            .status,
          400,
          query,
        );
      }
      const roles = (await call("/admin/roles", root, undefined, "admin")).data
        .roles;
      const role = roles.find((item) => item.name === "Admin");
      assert.equal(role.permissions.includes("payments.view"), false);
      const created = await call(
        "/admin/staff",
        root,
        {
          firstName: "Nina",
          lastName: "Reyes",
          email: "payment-reviewer@example.com",
          password: "Orbit23!Delta",
          roleId: role.id,
          roomIds: [],
        },
        "admin",
      );
      assert.equal(created.status, 201);
      const staff = (
        await login("payment-reviewer@example.com", "admin", "Orbit23!Delta")
      ).cookie;
      assert.equal(
        (await call(adminPath, staff, undefined, "admin")).status,
        403,
      );
      await call(
        `/admin/roles/${role.id}`,
        root,
        { name: "Admin", permissions: ["payments.view"] },
        "admin",
        "PUT",
      );
      assert.equal(
        (await call(adminPath, staff, undefined, "admin")).data.total,
        fixtures.length,
      );
      await call(
        `/admin/roles/${role.id}`,
        root,
        { name: "Admin", permissions: [] },
        "admin",
        "PUT",
      );
      assert.equal(
        (await call(adminPath, staff, undefined, "admin")).status,
        403,
      );
    },
  );
}
