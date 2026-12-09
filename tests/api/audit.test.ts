import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { startTestServer } from "../helpers/server.ts";
import { postgresDatabase } from "../helpers/postgres.ts";
import { Database } from "../../server/database/index.ts";
import { csvLine } from "../../server/utils/auditCsv.ts";
import {
  ALL_PERMISSIONS,
  ADMIN_PERMISSIONS,
  staffHome,
  staffPageAllowed,
} from "../../shared/utils/permissions.ts";

test("audit CSV preserves quoted text and neutralizes spreadsheet formulas", () => {
  assert.equal(
    csvLine([
      '=HYPERLINK("x")',
      " +SUM(1,2)",
      "@SUM(1)",
      "-1+2",
      "\tformula",
      'a,"b"\nc',
      null,
    ]),
    '"\'=HYPERLINK(""x"")","\' +SUM(1,2)","\'@SUM(1)","\'-1+2","\'\tformula","a,""b""\nc",""\r\n',
  );
  assert.ok(ALL_PERMISSIONS.includes("audit.export"));
  assert.equal(ADMIN_PERMISSIONS.includes("audit.export"), false);
  const viewer = { role: "admin", permissions: ["audit.view" as const] };
  assert.equal(staffHome(viewer), "/admin/audit");
  assert.equal(staffPageAllowed("/admin/audit", viewer), true);
  assert.equal(
    staffPageAllowed("/admin/audit", {
      role: "admin",
      permissions: ["audit.export"],
    }),
    false,
  );
});

for (const backend of ["sqlite", "postgres"] as const) {
  test(
    `${backend}: audit pagination, filters, scoped CSV and separate export permission`,
    { skip: backend === "postgres" && !process.env.TEST_DATABASE_URL },
    async (t) => {
      let server: Awaited<ReturnType<typeof startTestServer>> | undefined;
      let db: Database | undefined;
      const close = async () => {
        await server?.stop();
        await db?.close();
      };
      const url =
        backend === "postgres" ? await postgresDatabase(t, close) : "";
      server = await startTestServer(undefined, url);
      db = new Database({ url, file: join(server.dataDir, "game.sqlite") });
      if (!url) t.after(close);
      async function call(path: string, cookie = "", body?: object) {
        const response = await fetch(server!.url + "/api" + path, {
          method: body ? "POST" : "GET",
          headers: {
            "Content-Type": "application/json",
            "X-KK-Portal": "admin",
            cookie,
          },
          body: body ? JSON.stringify(body) : undefined,
        });
        const data = response.headers
          .get("content-type")
          ?.startsWith("text/csv")
          ? await response.text()
          : await response.json();
        assert.notEqual(
          response.status,
          500,
          `${path}: ${JSON.stringify(data)} ${server!.output()}`,
        );
        return {
          status: response.status,
          data,
          headers: response.headers,
          cookie: response.headers.get("set-cookie")?.split(";")[0] || "",
        };
      }
      const rootLogin = await call("/login", "", {
        email: "admin@local.invalid",
        password: "MidnightAdmin123!",
      });
      const root = rootLogin.cookie;
      async function staff(name: string, permissions: string[]) {
        const role = await call("/admin/roles", root, { name, permissions });
        const created = await call("/admin/staff", root, {
          firstName: name,
          lastName: "Reader",
          email: `${name.toLowerCase()}@example.com`,
          password: "Orbit23!Delta",
          roleId: role.data.id,
          roomIds: [1],
        });
        assert.equal(created.status, 201);
        return (
          await call("/login", "", {
            email: `${name.toLowerCase()}@example.com`,
            password: "Orbit23!Delta",
          })
        ).cookie;
      }
      const viewer = await staff("Viewer", ["audit.view"]);
      const exporter = await staff("Exporter", ["audit.view", "audit.export"]);
      const exportOnly = await staff("Download", ["audit.export"]);
      const start = Date.parse("2025-06-15T00:00:00+08:00");
      for (let i = 0; i < 35; i++)
        await db.run(
          "INSERT INTO audit(admin_id,room_id,action,created,outcome,actor_name,actor_kind,target) VALUES(?,1,?,?,?,'Fixture Actor','staff','Fixture target')",
          rootLogin.data.user.id,
          `Audit fixture ${i}`,
          start + i,
          i % 2 ? "failure" : "success",
        );
      await db.run(
        "INSERT INTO audit(admin_id,room_id,action,created,outcome,actor_name,actor_kind) VALUES(NULL,2,'Audit fixture private',?,'success','AI detector','detector')",
        start,
      );
      await db.run(
        "INSERT INTO audit(admin_id,room_id,action,created,outcome,actor_name,actor_kind) VALUES(NULL,NULL,'Audit fixture global',?,'unknown','System','system')",
        start,
      );
      await db.run(
        "INSERT INTO audit(admin_id,room_id,action,created,outcome,actor_name,actor_kind) VALUES(NULL,1,'Audit fixture before',?,'failure','Unknown actor','unauthenticated')",
        start - 1,
      );
      await db.run(
        "INSERT INTO audit(admin_id,room_id,action,created,outcome,actor_name,actor_kind) VALUES(NULL,1,'Audit fixture last',?,'failure','Unknown actor','unauthenticated')",
        start + 86400000 - 1,
      );
      await db.run(
        "INSERT INTO audit(admin_id,room_id,action,created,outcome,actor_name,actor_kind) VALUES(NULL,1,'Audit fixture after',?,'failure','Unknown actor','unauthenticated')",
        start + 86400000,
      );
      const first = await call("/admin/audit?search=Audit%20fixture", root);
      assert.equal(first.data.audit.length, 10);
      assert.equal(first.data.pageSize, 10);
      assert.equal(first.data.total, 40);
      assert.ok(first.data.nextCursor);
      const second = await call(
        "/admin/audit?search=Audit%20fixture&page=2",
        root,
      );
      assert.equal(second.data.audit.length, 10);
      assert.equal(
        second.data.audit.some((row: any) =>
          first.data.audit.some((entry: any) => entry.id === row.id),
        ),
        false,
      );
      const cursor = await call(
        `/admin/audit?search=Audit%20fixture&before=${first.data.nextCursor}`,
        root,
      );
      assert.deepEqual(
        cursor.data.audit.map((entry: any) => entry.id),
        second.data.audit.map((entry: any) => entry.id),
      );
      const filtered =
        "/admin/audit?search=Audit%20fixture&outcome=failure&actor_kind=staff&room_id=1&from=2025-06-15&to=2025-06-15";
      const matching = await call(filtered, exporter);
      assert.equal(matching.data.total, 17);
      assert.ok(
        matching.data.audit.every(
          (entry: any) =>
            entry.outcome === "failure" &&
            entry.room_id === 1 &&
            entry.actor_kind === "staff",
        ),
      );
      assert.deepEqual(
        matching.data.rooms.map((room: any) => room.id),
        [1],
      );
      const scoped = await call("/admin/audit?search=Audit%20fixture", viewer);
      assert.equal(scoped.data.total, 38);
      assert.equal(
        (await call("/admin/audit?room_id=2", viewer)).data.total,
        0,
      );
      const day = await call(
        "/admin/audit?search=Audit%20fixture&from=2025-06-15&to=2025-06-15",
        root,
      );
      assert.equal(day.data.total, 38);
      for (const query of [
        "page=0",
        "page=NaN",
        "page=9007199254740991",
        "outcome=other",
        "actor_kind=player",
        "room_id=-1",
        "from=2025-02-29",
        "from=2025-06-16&to=2025-06-15",
        "search=" + "x".repeat(101),
        "outcome=success&outcome=failure",
      ])
        assert.equal(
          (await call("/admin/audit?" + query, root)).status,
          400,
          query,
        );
      assert.equal((await call("/admin/audit/export", viewer)).status, 403);
      assert.equal((await call("/admin/audit/export", exportOnly)).status, 403);
      assert.equal((await call("/admin/audit/export")).status, 401);
      assert.ok(
        await db.get(
          "SELECT id FROM audit WHERE action='Audit trail export' AND outcome='failure' AND status=403",
        ),
      );
      const exported = await call(
        filtered.replace("/admin/audit?", "/admin/audit/export?") + "&page=2",
        exporter,
      );
      assert.equal(exported.status, 200);
      assert.match(
        exported.headers.get("content-disposition")!,
        /attachment; filename="audit-trail-.*\.csv"/,
      );
      assert.equal(exported.headers.get("cache-control"), "private, no-store");
      assert.equal([...exported.data.matchAll(/^"\d+",/gm)].length, 17);
      assert.equal(exported.data.includes("Audit fixture private"), false);
      assert.equal(exported.data.includes("Audit fixture global"), false);
      assert.equal(exported.data.includes("Orbit23!Delta"), false);
      assert.match(exported.data, /2025-06-15T00:00:00\.001\+08:00/);
      assert.ok(
        await db.get(
          "SELECT id FROM audit WHERE action='Exported audit trail' AND target='CSV; 17 records'",
        ),
      );
      await db.run(
        "INSERT INTO audit(admin_id,room_id,action,created,outcome,actor_name,actor_kind,target,reason) VALUES(NULL,1,?,?,'failure','CSV fixture','system',?,?)",
        '=HYPERLINK("unsafe")',
        start,
        "CSV fixture target",
        'Line one, "quoted"\nLine two',
      );
      const safe = await call("/admin/audit/export?search=CSV%20fixture", root);
      assert.ok(safe.data.includes('"\'=HYPERLINK(""unsafe"")"'));
      assert.ok(safe.data.includes('"Line one, ""quoted""\nLine two"'));
      const empty = await call(
        "/admin/audit/export?search=missing-record",
        root,
      );
      assert.equal([...empty.data.matchAll(/^"\d+",/gm)].length, 0);
      // More than one stream batch must be exported without truncation or duplicates.
      await db.transaction(async () => {
        for (let i = 0; i < 1005; i++)
          await db!.run(
            "INSERT INTO audit(admin_id,room_id,action,created,outcome) VALUES(NULL,1,?,?,'unknown')",
            `Bulk export fixture ${i}`,
            start,
          );
      });
      const bulk = await call(
        "/admin/audit/export?search=Bulk%20export%20fixture",
        exporter,
      );
      const ids = [...bulk.data.matchAll(/^"(\d+)",/gm)].map(
        (match: RegExpMatchArray) => match[1],
      );
      assert.equal(ids.length, 1005);
      assert.equal(new Set(ids).size, 1005);
    },
  );
}
