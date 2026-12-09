import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { startTestServer } from "../helpers/server.ts";
import { postgresDatabase } from "../helpers/postgres.ts";
import { Database } from "../../server/database/index.ts";
import {
  ALL_PERMISSIONS,
  OPERATOR_PERMISSIONS,
  type Permission,
} from "../../shared/utils/permissions.ts";
import {
  generateStaffPassword,
  staffPasswordError,
} from "../../shared/utils/staffPassword.ts";

test("staff passwords reuse player strength and reject personal names", () => {
  const personal = { firstName: "Mary Ann", lastName: "De la Cruz" };
  for (const password of [
    "weak",
    "orbit23!delta",
    "ORBIT23!DELTA",
    "Orbit!!Delta",
    "Orbit23Delta",
    "Orbit23!Mary",
    "Orbit23!Cruz",
  ])
    assert.ok(staffPasswordError({ ...personal, password }), password);
  assert.equal(
    staffPasswordError({ ...personal, password: "Orbit23!Delta" }),
    undefined,
  );
  const suggestions = new Set(
    Array.from({ length: 20 }, () => generateStaffPassword(personal)),
  );
  assert.equal(suggestions.size, 20);
  for (const password of suggestions) {
    assert.equal(password.length, 20);
    assert.equal(staffPasswordError({ ...personal, password }), undefined);
  }
});

for (const backend of ["sqlite", "postgres"] as const) {
  test(
    `${backend}: RBAC permissions, room scope, delegation, protected Super Admin and sessions`,
    { skip: backend === "postgres" && !process.env.TEST_DATABASE_URL },
    async (t) => {
      let server: Awaited<ReturnType<typeof startTestServer>> | undefined;
      let db: Database | undefined;
      const url =
        backend === "postgres"
          ? await postgresDatabase(t, async () => {
              await server?.stop();
              await db?.close();
            })
          : "";
      server = await startTestServer(undefined, url);
      db = new Database({ url, file: join(server.dataDir, "game.sqlite") });
      if (!url)
        t.after(async () => {
          await db?.close();
          await server?.stop();
        });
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
          },
          body: body ? JSON.stringify(body) : undefined,
        });
        const data = await response.json();
        assert.notEqual(
          response.status,
          500,
          `${method} ${path}: ${JSON.stringify(data)}\n${server!.output()}`,
        );
        return {
          status: response.status,
          data,
          cookie: response.headers.get("set-cookie")?.split(";")[0] || "",
        };
      }
      const login = (email: string, password = "Orbit23!Delta") =>
        call("/login", "", { email, password });
      const rootLogin = await login("ADMIN@LOCAL.INVALID", "MidnightAdmin123!");
      assert.equal(rootLogin.status, 200);
      let root = rootLogin.cookie;
      const rootId = rootLogin.data.user.id;
      assert.equal(rootLogin.data.user.isSuperAdmin, true);
      assert.equal(
        rootLogin.data.user.permissions.length,
        ALL_PERMISSIONS.length,
      );
      assert.equal("password" in rootLogin.data.user, false);
      assert.equal(
        (
          await call("/login", "", {
            username: "admin",
            password: "MidnightAdmin123!",
          })
        ).status,
        401,
      );
      assert.equal(
        (
          await call("/login", "", {
            email: "player@local.invalid",
            password: "MidnightPlayer123!",
          })
        ).status,
        403,
      );
      const player = (
        await call(
          "/login",
          "",
          { email: "player@local.invalid", password: "MidnightPlayer123!" },
          "POST",
          "player",
        )
      ).cookie;
      assert.ok(player);
      assert.equal(
        (await call("/admin/staff", player, undefined, "GET", "player")).status,
        403,
      );
      assert.equal((await call("/admin/staff")).status, 401);
      const defaults = (await call("/admin/roles", root)).data.roles;
      const operatorRole = defaults.find((role) => role.name === "Operator").id;
      const adminRole = defaults.find((role) => role.name === "Admin").id;
      assert.deepEqual(
        defaults.find((role) => role.name === "Operator").permissions.sort(),
        [...OPERATOR_PERMISSIONS].sort(),
      );
      const create = (email: string, roleId: number, roomIds: number[] = []) =>
        call("/admin/staff", root, {
          firstName: "Nina",
          lastName: "Reyes",
          email,
          password: "Orbit23!Delta",
          roleId,
          roomIds,
          isSuperAdmin: true,
          role: "player",
        });
      assert.equal(
        (
          await call("/admin/staff", root, {
            firstName: " ",
            lastName: "Reyes",
            email: "bad",
            password: "weak",
            roleId: operatorRole,
          })
        ).status,
        400,
      );
      assert.equal(
        (
          await call("/admin/staff", root, {
            firstName: "Nina",
            lastName: "Reyes",
            email: "nina@example.com",
            password: "Orbit23!nina",
            roleId: operatorRole,
          })
        ).status,
        400,
      );
      const operator = await create("operator@example.com", operatorRole, [1]);
      assert.equal(operator.status, 201);
      assert.equal(operator.data.user.isSuperAdmin, false);
      const operatorId = operator.data.user.id;
      assert.equal(
        (await create("OPERATOR@EXAMPLE.COM", operatorRole)).status,
        409,
      );
      assert.equal(
        (await create("player@local.invalid", operatorRole)).status,
        409,
      );
      const operatorCookie = (await login("operator@example.com")).cookie;
      assert.ok(operatorCookie);
      assert.deepEqual(
        (await call("/rooms", operatorCookie)).data.rooms.map(
          (room) => room.id,
        ),
        [1],
      );
      assert.equal((await call("/rooms/2", operatorCookie)).status, 403);
      assert.equal(
        (await call("/rooms/2/messages", operatorCookie)).status,
        403,
      );
      assert.equal(
        (
          await call("/admin/rooms/2/action", operatorCookie, {
            action: "start",
          })
        ).status,
        403,
      );
      const events = await fetch(
        server.url + "/api/events?portal=admin&room=2",
        { headers: { cookie: operatorCookie } },
      );
      assert.equal(events.status, 403);
      await events.body?.cancel();
      assert.equal(
        (await call("/admin/dashboard", operatorCookie)).status,
        403,
      );
      assert.equal(
        (
          await call(
            "/admin/settings",
            operatorCookie,
            { announcement: "Blocked" },
            "PUT",
          )
        ).status,
        403,
      );
      assert.equal(
        (
          await call("/rooms/1/messages", operatorCookie, {
            text: "Staff message",
          })
        ).status,
        201,
      );
      const messages = (await call("/rooms/1/messages", operatorCookie)).data
        .messages;
      assert.equal(messages[0].name, "Nina Reyes");
      assert.equal(
        (
          await call("/admin/rooms/1/moderation", operatorCookie, {
            action: "delete",
            message_id: messages[0].id,
          })
        ).status,
        403,
      );

      const matrixRole = await call("/admin/roles", root, {
        name: "Permission matrix",
        permissions: ALL_PERMISSIONS,
      });
      assert.equal(matrixRole.status, 201);
      const matrixRoleId = matrixRole.data.id;
      const matrix = await create("matrix@example.com", matrixRoleId, [1, 2]);
      assert.equal(matrix.status, 201);
      const matrixId = matrix.data.user.id;
      const matrixCookie = (await login("matrix@example.com")).cookie;
      assert.ok(matrixCookie);
      await db.run(
        "DELETE FROM staff_rooms WHERE user_id=? AND room_id=2",
        matrixId,
      );
      for (const [path, body, method] of [
        ["/rooms/2", undefined, "GET"],
        ["/rooms/2/messages", undefined, "GET"],
        ["/rooms/2/messages", { text: "Blocked" }, "POST"],
        [
          "/rooms/2/reactions",
          { message_id: messages[0].id, emoji: "👍" },
          "POST",
        ],
        [
          "/admin/rooms/2",
          {
            name: "Blocked",
            subtitle: "",
            duration: 30,
            min_bet: 100,
            max_bet: 1000,
          },
          "PUT",
        ],
        [
          "/admin/rooms/2/stream",
          { stream_provider: "off", srs_whep_url: "" },
          "PUT",
        ],
        [
          "/admin/rooms/2/staff-stream",
          { staff_stream_provider: "off", staff_srs_whep_url: "" },
          "PUT",
        ],
        ["/admin/rooms/2/invitations", undefined, "GET"],
        [
          "/admin/rooms/2/invitations",
          { action: "invite", user_id: 2 },
          "POST",
        ],
        [
          "/admin/rooms/2/moderation",
          { action: "delete", message_id: messages[0].id },
          "POST",
        ],
        ["/admin/rooms/2/action", { action: "start" }, "POST"],
      ] as [string, object | undefined, string][])
        assert.equal(
          (await call(path, matrixCookie, body, method)).status,
          403,
          path,
        );
      await db.run(
        "INSERT INTO staff_rooms(user_id,room_id) VALUES(?,2)",
        matrixId,
      );
      const cases: [Permission, string, object | undefined, string][] = [
        ["dashboard.view", "/admin/dashboard", undefined, "GET"],
        ["audit.view", "/admin/audit", undefined, "GET"],
        ["rooms.view", "/rooms", undefined, "GET"],
        ["rooms.create", "/admin/rooms", {}, "POST"],
        ["rooms.update", "/admin/rooms/1", {}, "PUT"],
        ["rooms.view", "/admin/rooms/1/detection", undefined, "GET"],
        ["rooms.update", "/admin/rooms/1/detection", {}, "PUT"],
        ["rounds.settle", "/admin/rooms/1/detection", {}, "POST"],
        [
          "rounds.settle",
          "/admin/rooms/1/detection/image?attempt=unknown",
          undefined,
          "GET",
        ],
        ...(["start", "break", "final", "settle"] as const).map(
          (action) =>
            [
              `rounds.${action}` as Permission,
              "/admin/rooms/1/action",
              { action, result: "kara" },
              "POST",
            ] as [Permission, string, object, string],
        ),
        ["streams.update", "/admin/rooms/1/stream", {}, "PUT"],
        ["staff_streams.update", "/admin/rooms/1/staff-stream", {}, "PUT"],
        ["players.search", "/admin/players?search=play", undefined, "GET"],
        ["invitations.view", "/admin/rooms/1/invitations", undefined, "GET"],
        [
          "invitations.create",
          "/admin/rooms/1/invitations",
          { action: "invite", user_id: 2 },
          "POST",
        ],
        [
          "invitations.revoke",
          "/admin/rooms/1/invitations",
          { action: "revoke", user_id: 2 },
          "POST",
        ],
        ["chat.view", "/rooms/1/messages", undefined, "GET"],
        ["chat.send", "/rooms/1/messages", { text: "Blocked" }, "POST"],
        [
          "chat.delete",
          "/admin/rooms/1/moderation",
          { action: "delete", message_id: messages[0].id },
          "POST",
        ],
        [
          "chat.mute",
          "/admin/rooms/1/moderation",
          { action: "mute", user_id: 2 },
          "POST",
        ],
        ["settings.view", "/admin/settings", undefined, "GET"],
        [
          "settings.update",
          "/admin/settings",
          { announcement: "Blocked" },
          "PUT",
        ],
        ["staff.view", "/admin/staff", undefined, "GET"],
        ["staff.create", "/admin/staff", {}, "POST"],
        ["staff.update", `/admin/staff/${operatorId}/profile`, {}, "PUT"],
        [
          "staff.set_status",
          `/admin/staff/${operatorId}/status`,
          { active: false },
          "PUT",
        ],
        [
          "staff.reset_password",
          `/admin/staff/${operatorId}/password`,
          { password: "Orbit45!Delta" },
          "PUT",
        ],
        [
          "staff.assign_role",
          `/admin/staff/${operatorId}/role`,
          { roleId: operatorRole },
          "PUT",
        ],
        [
          "staff.assign_rooms",
          `/admin/staff/${operatorId}/rooms`,
          { roomIds: [] },
          "PUT",
        ],
        ["roles.view", "/admin/roles", undefined, "GET"],
        [
          "roles.create",
          "/admin/roles",
          { name: "Blocked", permissions: [] },
          "POST",
        ],
        [
          "roles.update",
          `/admin/roles/${operatorRole}`,
          { name: "Blocked", permissions: [] },
          "PUT",
        ],
        ["roles.delete", `/admin/roles/${operatorRole}`, undefined, "DELETE"],
      ];
      for (const [permission, path, body, method] of cases) {
        await db.run(
          "DELETE FROM role_permissions WHERE role_id=? AND permission=?",
          matrixRoleId,
          permission,
        );
        assert.equal(
          (await call(path, matrixCookie, body, method)).status,
          403,
          permission,
        );
        await db.run(
          "INSERT INTO role_permissions(role_id,permission) VALUES(?,?)",
          matrixRoleId,
          permission,
        );
      }
      assert.equal(new Set(cases.map((row) => row[0])).size, 32);
      await db.run(
        "UPDATE rooms SET staff_stream_provider='srs',staff_srs_whep_url='https://example.com/staff/whep' WHERE id=1",
      );
      await db.run(
        "DELETE FROM role_permissions WHERE role_id=? AND permission='staff_streams.view'",
        matrixRoleId,
      );
      assert.equal(
        (await call("/rooms/1", matrixCookie)).data.room.staff_srs_whep_url,
        "",
      );
      assert.equal(
        (await call("/rooms/1", player, undefined, "GET", "player")).data.room
          .staff_srs_whep_url,
        "https://example.com/staff/whep",
      );
      await db.run(
        "INSERT INTO role_permissions(role_id,permission) VALUES(?,'staff_streams.view')",
        matrixRoleId,
      );
      assert.equal(
        (await call("/rooms/1", matrixCookie)).data.room.staff_stream_provider,
        "srs",
      );
      assert.equal(
        (
          await call(
            `/admin/roles/${matrixRoleId}`,
            matrixCookie,
            { name: "Own role", permissions: [] },
            "PUT",
          )
        ).status,
        403,
      );
      assert.equal(
        (
          await call(
            `/admin/staff/${matrixId}/role`,
            matrixCookie,
            { roleId: operatorRole },
            "PUT",
          )
        ).status,
        403,
      );
      for (const action of ["profile", "status", "role", "rooms", "password"])
        assert.equal(
          (await call(`/admin/staff/${rootId}/${action}`, root, {}, "PUT"))
            .status,
          403,
          action,
        );
      await assert.rejects(
        db.run("UPDATE users SET is_super_admin=1 WHERE id=?", operatorId),
      );

      const admin = await create("manager@example.com", adminRole, [1]);
      assert.equal(admin.status, 201);
      const adminCookie = (await login("manager@example.com")).cookie;
      assert.ok(adminCookie);
      assert.equal(
        (
          await call(
            `/admin/staff/${operatorId}/rooms`,
            adminCookie,
            { roomIds: [2] },
            "PUT",
          )
        ).status,
        403,
      );
      assert.equal(
        (
          await call(
            `/admin/staff/${operatorId}/rooms`,
            root,
            { roomIds: [1, 2] },
            "PUT",
          )
        ).status,
        200,
      );
      assert.equal(
        (
          await call(
            `/admin/staff/${operatorId}/rooms`,
            adminCookie,
            { roomIds: [] },
            "PUT",
          )
        ).status,
        200,
      );
      assert.deepEqual(
        (await call("/me", operatorCookie)).data.user.roomIds,
        [2],
      );
      assert.equal((await call("/rooms/1", operatorCookie)).status, 403);
      assert.equal((await call("/rooms/2", operatorCookie)).status, 200);
      assert.equal(
        (
          await call("/admin/roles", adminCookie, {
            name: "Escalation",
            permissions: ALL_PERMISSIONS,
          })
        ).status,
        403,
      );
      await db.run(
        "INSERT INTO role_permissions(role_id,permission) VALUES(?,'roles.create')",
        adminRole,
      );
      assert.equal(
        (
          await call("/admin/roles", adminCookie, {
            name: "Escalation",
            permissions: ["staff.reset_password"],
          })
        ).status,
        403,
      );
      assert.equal(
        (
          await call(
            `/admin/staff/${matrixId}/rooms`,
            adminCookie,
            { roomIds: [1] },
            "PUT",
          )
        ).status,
        403,
      );
      const createdRoom = await call("/admin/rooms", adminCookie, {
        name: "Owned room",
        subtitle: "",
        duration: 30,
        min_bet: 100,
        max_bet: 1000,
      });
      assert.equal(createdRoom.status, 201);
      assert.equal(
        (await call(`/rooms/${createdRoom.data.id}`, adminCookie)).status,
        200,
      );
      await db.run(
        "INSERT INTO rounds(room_id,round_number,result,pool,fee,created) VALUES(1,1,'kara',100,5,?)",
        Date.now(),
      );
      await db.run(
        "INSERT INTO rounds(room_id,round_number,result,pool,fee,created) VALUES(2,1,'kara',1000,50,?)",
        Date.now(),
      );
      const dashboard = (await call("/admin/dashboard", adminCookie)).data;
      assert.equal(dashboard.rounds, 1);
      assert.equal(dashboard.fees, 5);
      assert.equal("audit" in dashboard, false);
      const audit = (await call("/admin/audit", adminCookie)).data.audit;
      assert.ok(
        audit.every(
          (entry) =>
            entry.room_id === 1 || entry.room_id === createdRoom.data.id,
        ),
      );
      assert.equal((await call("/admin/dashboard", root)).data.fees, 55);

      assert.equal(
        (
          await call(
            `/admin/staff/${operatorId}/password`,
            root,
            { password: "Orbit45!Delta" },
            "PUT",
          )
        ).status,
        200,
      );
      assert.equal((await call("/me", operatorCookie)).data.user, null);
      const resetCookie = (await login("operator@example.com", "Orbit45!Delta"))
        .cookie;
      assert.ok(resetCookie);
      assert.equal(
        (
          await call(
            `/admin/staff/${operatorId}/status`,
            root,
            { active: false },
            "PUT",
          )
        ).status,
        200,
      );
      assert.equal((await call("/me", resetCookie)).data.user, null);
      assert.equal(
        (await login("operator@example.com", "Orbit45!Delta")).status,
        401,
      );
      assert.equal(
        (
          await call(
            `/admin/staff/${operatorId}/status`,
            root,
            { active: true },
            "PUT",
          )
        ).status,
        200,
      );
      assert.equal(
        (await login("operator@example.com", "Orbit45!Delta")).status,
        200,
      );
      assert.equal(
        (await call(`/admin/roles/${operatorRole}`, root, undefined, "DELETE"))
          .status,
        409,
      );
      const unused = await call("/admin/roles", root, {
        name: "Unused",
        permissions: [],
      });
      assert.equal(
        (
          await call(
            `/admin/roles/${unused.data.id}`,
            root,
            { name: "Renamed", permissions: ["chat.view"] },
            "PUT",
          )
        ).status,
        200,
      );
      assert.equal(
        (
          await call(
            `/admin/roles/${unused.data.id}`,
            root,
            undefined,
            "DELETE",
          )
        ).status,
        200,
      );
      assert.equal(
        (
          await call("/password", root, {
            currentPassword: "MidnightAdmin123!",
            password: "weak-password",
          })
        ).status,
        400,
      );
      const changed = await call("/password", root, {
        currentPassword: "MidnightAdmin123!",
        password: "Orbit45!Delta",
      });
      assert.equal(changed.status, 200);
      root = changed.cookie;
      assert.ok(root);
      assert.equal((await call("/me", root)).data.user.isSuperAdmin, true);
      const managementAudit = (await call("/admin/audit", root)).data.audit;
      assert.ok(managementAudit.some((entry) => entry.room_id === null));
      assert.equal(
        JSON.stringify(managementAudit).includes("Orbit45!Delta"),
        false,
      );
      const racing = await Promise.all([
        ...Array.from({ length: 4 }, () => login("matrix@example.com")),
        call(
          `/admin/staff/${matrixId}/password`,
          root,
          { password: "Orbit67!Delta" },
          "PUT",
        ),
      ]);
      assert.equal(racing[4]!.status, 200);
      for (const attempt of racing.slice(0, 4)) {
        assert.ok([200, 401, 409].includes(attempt.status));
        if (attempt.cookie)
          assert.equal((await call("/me", attempt.cookie)).data.user, null);
      }
      if (!url) {
        const dir = server.dataDir;
        await db.close();
        await server.stop(false);
        server = await startTestServer(dir);
        db = new Database({ file: join(dir, "game.sqlite") });
        assert.equal((await call("/me", root)).data.user.isSuperAdmin, true);
        assert.equal(
          (await db.get<{ n: number }>(
            "SELECT COUNT(*) n FROM users WHERE is_super_admin=1",
          ))!.n,
          1,
        );
        assert.equal(
          (await db.get<{ n: number }>(
            "SELECT COUNT(*) n FROM staff_roles WHERE name='Admin'",
          ))!.n,
          1,
        );
      }
    },
  );
}
