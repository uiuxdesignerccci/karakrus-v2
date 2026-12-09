import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { startTestServer } from "../helpers/server.ts";
import { postgresDatabase } from "../helpers/postgres.ts";
import { Database } from "../../server/database/index.ts";
import { digest } from "../../server/utils/security.ts";

async function allAudit(
  read: (
    path: string,
  ) => Promise<{ data: { audit: any[]; nextCursor: number | null } }>,
) {
  const entries: any[] = [];
  let before: number | null = null;
  do {
    const response = await read(
      "/admin/audit" + (before ? `?before=${before}` : ""),
    );
    entries.push(...response.data.audit);
    before = response.data.nextCursor;
  } while (before);
  return entries;
}

for (const backend of ["sqlite", "postgres"] as const) {
  test(
    `${backend}: session conflict, concurrent replacement, ownership and staff audit`,
    {
      skip: backend === "postgres" && !process.env.TEST_DATABASE_URL,
    },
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
      async function call(
        path: string,
        cookie = "",
        body?: object,
        method = body ? "POST" : "GET",
        portal = "admin",
      ) {
        const response = await fetch(server!.url + "/api" + path, {
          method,
          headers: {
            "Content-Type": "application/json",
            "X-KK-Portal": portal,
            cookie,
            "User-Agent": "Mozilla/5.0 (Macintosh) Chrome/130.0",
          },
          body: body ? JSON.stringify(body) : undefined,
        });
        const data = await response.json();
        assert.notEqual(
          response.status,
          500,
          `${path}: ${JSON.stringify(data)} ${server!.output()}`,
        );
        return {
          status: response.status,
          data,
          cookie: response.headers.get("set-cookie")?.split(";")[0] || "",
        };
      }
      const credentials = {
        email: "admin@local.invalid",
        password: "MidnightAdmin123!",
      };
      const first = await call("/login", "", credentials);
      assert.equal(first.status, 200);
      const original = first.cookie;
      const rootId = first.data.user.id;
      const sessions = (await call("/sessions", original)).data.sessions;
      assert.equal(sessions.length, 1);
      assert.equal(sessions[0].current, true);
      assert.equal(sessions[0].device, "Chrome on macOS");
      assert.ok(
        sessions[0].created && sessions[0].last_seen && sessions[0].expires,
      );
      const serialized = JSON.stringify(sessions);
      assert.equal(serialized.includes(digest(original.split("=")[1]!)), false);
      assert.equal(serialized.includes(original.split("=")[1]!), false);
      assert.equal((await call("/sessions")).status, 401);
      const repeated = await call("/login", original, credentials);
      assert.equal(repeated.status, 200);
      assert.equal(repeated.cookie, "");
      const invalid = await call("/login", "", {
        ...credentials,
        password: "SecretMustNotBeLogged!",
      });
      assert.equal(invalid.status, 401);
      assert.equal("sessionConflict" in invalid.data, false);
      const conflict = await call("/login", "", credentials);
      assert.equal(conflict.status, 409);
      assert.equal(conflict.cookie, "");
      assert.equal(conflict.data.sessionConflict.id, sessions[0].id);
      assert.equal(conflict.data.sessionConflict.current, false);
      assert.equal((await call("/me", original)).data.user.id, rootId);
      const replacementBody = {
        ...credentials,
        replaceSessionId: sessions[0].id,
      };
      const concurrent = await Promise.all([
        call("/login", "", replacementBody),
        call("/login", "", replacementBody),
      ]);
      assert.deepEqual(concurrent.map((r) => r.status).sort(), [200, 409]);
      const root = concurrent.find((r) => r.status === 200)!.cookie;
      assert.equal((await call("/me", original)).data.user, null);
      assert.equal(
        (await db.get<{ n: number }>(
          "SELECT COUNT(*) n FROM sessions WHERE user_id=?",
          rootId,
        ))!.n,
        1,
      );
      const stale = await call("/login", "", replacementBody);
      assert.equal(stale.status, 409);
      assert.notEqual(stale.data.sessionConflict.id, sessions[0].id);
      assert.equal(
        (
          await call(
            "/admin/settings",
            root,
            { announcement: "Session test" },
            "PUT",
          )
        ).status,
        200,
      );
      assert.equal(
        (await call("/admin/settings", root, { announcement: 42 }, "PUT"))
          .status,
        400,
      );
      const operatorRole = (await call("/admin/roles", root)).data.roles.find(
        (r: { name: string }) => r.name === "Operator",
      ).id;
      const created = await call("/admin/staff", root, {
        firstName: "Nina",
        lastName: "Reyes",
        email: "session-operator@example.com",
        password: "Orbit23!Delta",
        roleId: operatorRole,
        roomIds: [1],
      });
      assert.equal(created.status, 201);
      const staffId = created.data.user.id;
      const staffLogin = await call("/login", "", {
        email: "session-operator@example.com",
        password: "Orbit23!Delta",
      });
      assert.equal(staffLogin.status, 200);
      const staff = staffLogin.cookie;
      const staffSession = (
        await call(`/admin/staff/${staffId}/sessions`, root)
      ).data.sessions[0];
      assert.equal(staffSession.current, false);
      assert.equal(
        (await call(`/admin/staff/${rootId}/sessions`, staff)).status,
        403,
      );
      assert.equal(
        (await call(`/admin/staff/${staffId}/sessions`, staff)).status,
        403,
      );
      assert.equal(
        (await call(`/sessions/${staffSession.id}`, root, undefined, "DELETE"))
          .status,
        404,
      );
      assert.equal(
        (await call("/admin/rooms/2/action", staff, { action: "start" }))
          .status,
        403,
      );
      assert.equal(
        (
          await call(
            `/admin/staff/${staffId}/sessions/${staffSession.id}`,
            root,
            undefined,
            "DELETE",
          )
        ).status,
        200,
      );
      assert.equal((await call("/me", staff)).data.user, null);
      assert.equal(
        (await call("/admin/rooms/1/action", staff, { action: "start" }))
          .status,
        401,
      );
      const currentSession = (await call("/sessions", root)).data.sessions[0];
      await db.run(
        "UPDATE sessions SET last_seen=? WHERE user_id=?",
        Date.now() - 120000,
        rootId,
      );
      const touched = (await call("/sessions", root)).data.sessions[0]
        .last_seen;
      assert.ok(touched > currentSession.last_seen);
      assert.equal(
        (await call("/sessions", root)).data.sessions[0].last_seen,
        touched,
      );
      const audit = await allAudit((path) => call(path, root));
      assert.ok(
        audit.some(
          (e: any) => e.action === "Staff signed in" && e.outcome === "success",
        ),
      );
      assert.ok(
        audit.some(
          (e: any) =>
            e.actor_kind === "unauthenticated" &&
            e.outcome === "failure" &&
            e.status === 401 &&
            e.admin_id === null,
        ),
      );
      assert.ok(
        audit.some(
          (e: any) =>
            e.action === "Updated club announcement" && e.outcome === "success",
        ),
      );
      assert.ok(
        audit.some(
          (e: any) =>
            e.action === "Portal settings change" &&
            e.outcome === "failure" &&
            e.status === 400,
        ),
      );
      assert.ok(
        audit.some(
          (e: any) =>
            e.room_id === 2 &&
            e.admin_id === staffId &&
            e.outcome === "failure",
        ),
      );
      assert.ok(
        audit.some(
          (e: any) =>
            e.action === "Ended staff session" &&
            e.target === `Staff #${staffId}`,
        ),
      );
      assert.equal(
        JSON.stringify(audit).includes("SecretMustNotBeLogged!"),
        false,
      );
      assert.equal(JSON.stringify(audit).includes(credentials.password), false);
      assert.equal(JSON.stringify(audit).includes(root.split("=")[1]!), false);
      const snapshot = audit.find(
        (e: any) => e.action === "Updated club announcement",
      ).name;
      await db.run("UPDATE users SET first_name='Renamed' WHERE id=?", rootId);
      assert.equal(
        (await allAudit((path) => call(path, root))).find(
          (e: any) => e.action === "Updated club announcement",
        ).name,
        snapshot,
      );
      const ended = await call(
        `/sessions/${currentSession.id}`,
        root,
        undefined,
        "DELETE",
      );
      assert.equal(ended.data.current, true);
      assert.equal(ended.cookie, "kk_admin_session=");
      assert.equal((await call("/me", root)).data.user, null);
      // An expired row is removed under the account lock before issuing another session.
      const signedIn = await call("/login", "", credentials);
      await db.run(
        "UPDATE sessions SET expires=? WHERE user_id=?",
        Date.now() - 1,
        rootId,
      );
      assert.equal((await call("/me", signedIn.cookie)).data.user, null);
      assert.equal((await call("/login", "", credentials)).status, 200);
    },
  );

  test(
    `${backend}: player recovery and audit scope, pagination and rollback`,
    {
      skip: backend === "postgres" && !process.env.TEST_DATABASE_URL,
    },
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
      async function call(
        path: string,
        cookie = "",
        body?: object,
        method = body ? "POST" : "GET",
        portal = "player",
      ) {
        const response = await fetch(server!.url + "/api" + path, {
          method,
          headers: {
            "Content-Type": "application/json",
            "X-KK-Portal": portal,
            cookie,
          },
          body: body ? JSON.stringify(body) : undefined,
        });
        return {
          status: response.status,
          data: await response.json(),
          cookie: response.headers.get("set-cookie")?.split(";")[0] || "",
        };
      }
      const credentials = {
        email: "player@local.invalid",
        password: "MidnightPlayer123!",
      };
      const player = await call("/login", "", credentials);
      const conflict = await call("/login", "", credentials);
      assert.equal(conflict.status, 409);
      const replacement = await call("/login", "", {
        ...credentials,
        replaceSessionId: conflict.data.sessionConflict.id,
      });
      assert.equal(replacement.status, 200);
      assert.equal((await call("/me", player.cookie)).data.user, null);
      const rootLogin = await call(
        "/login",
        "",
        { email: "admin@local.invalid", password: "MidnightAdmin123!" },
        "POST",
        "admin",
      );
      assert.equal(rootLogin.status, 200);
      const root = rootLogin.cookie;
      assert.equal(
        (await call("/sessions", root, undefined, "GET", "player")).status,
        401,
      );
      assert.equal(
        (
          await call(
            "/admin/audit",
            replacement.cookie,
            undefined,
            "GET",
            "player",
          )
        ).status,
        403,
      );
      const adminCall = (
        path: string,
        body?: object,
        method = body ? "POST" : "GET",
      ) => call(path, root, body, method, "admin");
      const role = await adminCall("/admin/roles", {
        name: "Auditor",
        permissions: ["rooms.view", "audit.view"],
      });
      const staff = await adminCall("/admin/staff", {
        firstName: "Lia",
        lastName: "Santos",
        email: "audit-scope@example.com",
        password: "Orbit23!Delta",
        roleId: role.data.role?.id ?? role.data.id,
        roomIds: [1],
      });
      assert.equal(staff.status, 201, JSON.stringify(staff.data));
      const login = await call(
        "/login",
        "",
        { email: "audit-scope@example.com", password: "Orbit23!Delta" },
        "POST",
        "admin",
      );
      assert.equal(login.status, 200);
      const denied = await call(
        "/admin/rooms/1/action",
        login.cookie,
        { action: "start" },
        "POST",
        "admin",
      );
      assert.equal(denied.status, 403);
      // A second start fails inside the room transaction; only the first changes the round.
      assert.equal(
        (await adminCall("/admin/rooms/1/action", { action: "start" })).status,
        200,
      );
      assert.equal(
        (await adminCall("/admin/rooms/1/action", { action: "start" })).status,
        400,
      );
      assert.equal(
        (await db.get<{ round_number: number }>(
          "SELECT round_number FROM rooms WHERE id=1",
        ))!.round_number,
        1,
      );
      const scoped = await call(
        "/admin/audit",
        login.cookie,
        undefined,
        "GET",
        "admin",
      );
      assert.equal(scoped.status, 200);
      assert.ok(scoped.data.audit.length);
      assert.ok(scoped.data.audit.every((entry: any) => entry.room_id === 1));
      assert.ok(
        scoped.data.audit.some(
          (entry: any) => entry.outcome === "failure" && entry.status === 400,
        ),
      );
      if (backend === "sqlite") {
        await db.run(
          "CREATE TRIGGER reject_success BEFORE INSERT ON audit WHEN NEW.action='Updated club announcement' AND NEW.outcome='success' BEGIN SELECT RAISE(ABORT,'internal audit fault'); END",
        );
        const failedChange = await adminCall(
          "/admin/settings",
          { announcement: "Must roll back" },
          "PUT",
        );
        assert.equal(failedChange.status, 500);
        assert.equal(
          failedChange.data.error,
          "Something went wrong. Please try again.",
        );
        assert.notEqual(
          (
            await db.get<{ value: string }>(
              "SELECT value FROM settings WHERE key='announcement'",
            )
          )?.value,
          "Must roll back",
        );
        const recorded = (await adminCall("/admin/audit")).data.audit;
        assert.ok(
          recorded.some(
            (entry: any) =>
              entry.outcome === "failure" &&
              entry.status === 500 &&
              entry.reason === "Service unavailable.",
          ),
        );
        assert.equal(
          JSON.stringify(recorded).includes("internal audit fault"),
          false,
        );
        await db.run("DROP TRIGGER reject_success");
        await db.run(
          "CREATE TRIGGER reject_failure BEFORE INSERT ON audit WHEN NEW.outcome='failure' BEGIN SELECT RAISE(ABORT,'audit unavailable'); END",
        );
        assert.equal(
          (await adminCall("/admin/settings", { announcement: 42 }, "PUT"))
            .status,
          400,
        );
        await db.run("DROP TRIGGER reject_failure");
      }
      for (let i = 0; i < 35; i++)
        await db.run(
          "INSERT INTO audit(admin_id,room_id,action,created) VALUES(?,NULL,?,?)",
          rootLogin.data.user.id,
          `Historical ${i}`,
          Date.now(),
        );
      const first = await adminCall("/admin/audit");
      assert.equal(first.data.audit.length, 10);
      assert.ok(first.data.nextCursor);
      assert.equal(first.data.audit[0].outcome, "unknown");
      const second = await adminCall(
        `/admin/audit?before=${first.data.nextCursor}`,
      );
      assert.ok(second.data.audit.length);
      assert.ok(
        second.data.audit.every(
          (entry: any) => entry.id < first.data.nextCursor,
        ),
      );
      assert.equal((await adminCall("/admin/audit?before=NaN")).status, 400);
      await adminCall("/logout", {}, "POST");
      assert.ok(
        (await db.get<{ n: number }>(
          "SELECT COUNT(*) n FROM audit WHERE action='Staff signed out' AND outcome='success'",
        ))!.n,
      );
    },
  );
}
