import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { Database } from "../../server/database/index.ts";
import { hash, matches } from "../../server/utils/security.ts";
import { registrationPasswordError } from "../../shared/utils/registration.ts";
import { startTestServer } from "../helpers/server.ts";
import { postgresDatabase } from "../helpers/postgres.ts";

async function setup(t: TestContext, backend: string) {
  let server: Awaited<ReturnType<typeof startTestServer>>;
  let db: Database;
  const close = async () => {
    await db?.close();
    await server?.stop();
  };
  const url = backend === "postgres" ? await postgresDatabase(t, close) : "";
  server = await startTestServer(undefined, url);
  db = new Database({ url, file: join(server.dataDir, "game.sqlite") });
  if (!url) t.after(close);
  async function call(
    path: string,
    body?: object,
    cookie = "",
    method = body ? "POST" : "GET",
    portal = "player",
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
    const cookies = response.headers.getSetCookie();
    const data = await response.json();
    assert.notEqual(
      response.status,
      500,
      JSON.stringify(data) + server.output(),
    );
    return {
      status: response.status,
      data,
      cookies,
      session:
        cookies
          .find(
            (value) =>
              value.startsWith("kk_session=") &&
              !value.startsWith("kk_session=;"),
          )
          ?.split(";")[0] || "",
      recovery:
        cookies
          .find(
            (value) =>
              value.startsWith("kk_password_reset=") &&
              !value.startsWith("kk_password_reset=;"),
          )
          ?.split(";")[0] || "",
    };
  }
  const player = (await db.get<{ id: number }>(
    "SELECT id FROM users WHERE username='player'",
  ))!;
  const temporaryPassword = () =>
    [
      ...server.output().matchAll(/temporary password (\S+) \(30 minutes\)/g),
    ].at(-1)?.[1]!;
  const request = () =>
    call("/forgot-password", { email: " PLAYER@LOCAL.INVALID " });
  const login = (password = "MidnightPlayer123!") =>
    call("/login", { email: "PLAYER@LOCAL.INVALID", password });
  return { server, db, call, player, temporaryPassword, request, login };
}

for (const backend of ["sqlite", "postgres"]) {
  const skip = backend === "postgres" && !process.env.TEST_DATABASE_URL;
  test(
    `${backend}: temporary login forces a secure change and is consumed atomically`,
    { skip },
    async (t) => {
      const { db, call, player, temporaryPassword, request, login } =
        await setup(t, backend);
      const original = await login();
      assert.equal(original.status, 200);
      assert.equal(
        (await call("/reset-password/generate", {}, original.session)).status,
        401,
      );
      const before = await db.get(
        "SELECT password FROM users WHERE id=?",
        player.id,
      );
      assert.deepEqual((await request()).data, { ok: true });
      const temporary = temporaryPassword();
      assert.equal(temporary.length, 20);
      const stored = (await db.get<any>(
        "SELECT * FROM password_recoveries WHERE user_id=?",
        player.id,
      ))!;
      assert.notEqual(stored.password, temporary);
      assert.ok(matches(temporary, stored.password));
      assert.ok(stored.expires > Date.now() + 29 * 60_000);
      assert.deepEqual(
        await db.get("SELECT password FROM users WHERE id=?", player.id),
        before,
      );
      assert.equal(
        (await call("/me", undefined, original.session)).data.user.id,
        player.id,
      );
      assert.equal(
        (
          await call(
            "/login",
            { email: "player@local.invalid", password: "MidnightPlayer123!" },
            original.session,
          )
        ).status,
        200,
      );

      const attempts = await Promise.all([login(temporary), login(temporary)]);
      assert.deepEqual(attempts.map((r) => r.status).sort(), [200, 401]);
      const recovery = attempts.find((r) => r.status === 200)!;
      assert.deepEqual(recovery.data, { needsPasswordChange: true });
      assert.equal(recovery.session, "");
      assert.ok(recovery.recovery);
      assert.match(recovery.cookies.join(";"), /HttpOnly/);
      assert.match(recovery.cookies.join(";"), /SameSite=Lax/i);
      assert.match(recovery.cookies.join(";"), /Path=\/(?:;|$)/);
      assert.equal(
        (await call("/me", undefined, original.session)).data.user,
        null,
      );
      assert.equal((await login()).status, 401);
      assert.equal(
        (await call("/me", undefined, recovery.recovery)).data.user,
        null,
      );
      assert.equal(
        (
          await call(
            "/rooms/1/bets",
            { side: "kara", amount: 1000 },
            recovery.recovery,
          )
        ).status,
        401,
      );
      assert.equal(
        (
          await call(
            "/password",
            { currentPassword: temporary, password: "Orbit23!Delta" },
            recovery.recovery,
          )
        ).status,
        401,
      );
      assert.equal(
        (await call("/reset-password", undefined, recovery.recovery)).status,
        200,
      );
      const suggestion = await call(
        "/reset-password/generate",
        {},
        recovery.recovery,
      );
      assert.equal(suggestion.status, 200);
      assert.deepEqual(Object.keys(suggestion.data), ["password"]);
      assert.equal(suggestion.data.password.length, 20);
      assert.equal(
        registrationPasswordError({
          password: suggestion.data.password,
          firstName: "Alex",
          lastName: "Reyes",
          email: "player@local.invalid",
          birthdate: "1995-01-01",
        }),
        undefined,
      );
      assert.notEqual(
        (await call("/reset-password/generate", {}, recovery.recovery)).data
          .password,
        suggestion.data.password,
      );
      assert.equal(
        (await call("/me", undefined, recovery.recovery)).data.user,
        null,
      );
      assert.equal(
        (await db.get<any>(
          "SELECT end_reason FROM session_history WHERE user_id=? ORDER BY id DESC",
          player.id,
        ))!.end_reason,
        "password_reset",
      );

      for (const password of ["weakpassword", "Orbit23!Alex", temporary])
        assert.equal(
          (await call("/reset-password", { password }, recovery.recovery))
            .status,
          400,
        );
      const changes = await Promise.all(
        [1, 2].map(() =>
          call(
            "/reset-password",
            { password: suggestion.data.password },
            recovery.recovery,
          ),
        ),
      );
      assert.deepEqual(changes.map((r) => r.status).sort(), [200, 401]);
      const changed = changes.find((r) => r.status === 200)!;
      assert.equal(changed.data.user.id, player.id);
      assert.ok(changed.session);
      assert.equal(
        (await call("/me", undefined, changed.session)).data.user.id,
        player.id,
      );
      assert.equal(
        (await call("/reset-password", undefined, recovery.recovery)).status,
        401,
      );
      assert.equal(
        await db.get(
          "SELECT * FROM password_recoveries WHERE user_id=?",
          player.id,
        ),
        undefined,
      );
      assert.equal((await login(temporary)).status, 401);
      await call("/logout", {}, changed.session);
      assert.equal((await login(suggestion.data.password)).status, 200);
    },
  );

  test(
    `${backend}: resend, expiry and password changes invalidate recovery credentials`,
    { skip },
    async (t) => {
      const { db, call, player, temporaryPassword, request, login } =
        await setup(t, backend);
      await request();
      const first = temporaryPassword();
      const initial = await db.get<any>(
        "SELECT * FROM password_recoveries WHERE user_id=?",
        player.id,
      );
      await request();
      assert.deepEqual(
        await db.get(
          "SELECT * FROM password_recoveries WHERE user_id=?",
          player.id,
        ),
        initial,
      );
      await db.run(
        "UPDATE password_recoveries SET sent=0 WHERE user_id=?",
        player.id,
      );
      await request();
      const second = temporaryPassword();
      assert.notEqual(first, second);
      assert.equal((await login(first)).status, 401);
      await db.run(
        "UPDATE password_recoveries SET expires=0 WHERE user_id=?",
        player.id,
      );
      assert.equal((await login(second)).status, 401);
      const original = await login();
      assert.equal(original.status, 200);
      assert.equal(
        (
          await call(
            "/password",
            {
              currentPassword: "MidnightPlayer123!",
              password: "all-lowercase-password",
            },
            original.session,
          )
        ).status,
        400,
      );
      assert.equal(
        (
          await call(
            "/password",
            { currentPassword: "MidnightPlayer123!", password: "Orbit23!1995" },
            original.session,
          )
        ).status,
        400,
      );
      const changed = await call(
        "/password",
        { currentPassword: "MidnightPlayer123!", password: "Orbit23!Delta" },
        original.session,
      );
      assert.equal(changed.status, 200);
      assert.equal(
        await db.get(
          "SELECT * FROM password_recoveries WHERE user_id=?",
          player.id,
        ),
        undefined,
      );
      await request();
      const recovery = await login(temporaryPassword());
      await db.run(
        "UPDATE password_recoveries SET expires=0 WHERE user_id=?",
        player.id,
      );
      assert.equal(
        (await call("/reset-password", undefined, recovery.recovery)).status,
        401,
      );
      assert.equal(
        (
          await call(
            "/reset-password",
            { password: "Orbit45!Delta" },
            recovery.recovery,
          )
        ).status,
        401,
      );
    },
  );

  test(
    `${backend}: private responses, account blocking and recovery boundaries`,
    { skip },
    async (t) => {
      const { db, call, player, request, temporaryPassword, login } =
        await setup(t, backend);
      const admin = await call(
        "/login",
        { email: "admin@local.invalid", password: "MidnightAdmin123!" },
        "",
        "POST",
        "admin",
      );
      const adminCookie = admin.cookies
        .find((cookie) => cookie.startsWith("kk_admin_session="))!
        .split(";")[0]!;
      await db.run(
        "INSERT INTO users(username,password,first_name,last_name,birthdate,email,verified,active) VALUES(?,?,?,?,?,?,0,1)",
        "pending",
        hash("Orbit23!Delta"),
        "Nina",
        "Cruz",
        "1990-01-01",
        "pending@example.com",
      );
      for (const email of [
        "missing@example.com",
        "admin@local.invalid",
        "pending@example.com",
      ])
        assert.deepEqual((await call("/forgot-password", { email })).data, {
          ok: true,
        });
      assert.equal(
        (await db.get<any>("SELECT COUNT(*) n FROM password_recoveries"))!.n,
        0,
      );
      assert.equal(
        (await call("/forgot-password", { email: "invalid" })).status,
        400,
      );
      await request();
      const temporary = temporaryPassword();
      assert.equal(
        (await call("/forgot-password", { email: "missing@example.com" }))
          .status,
        429,
      );
      assert.equal((await call("/reset-password")).status, 401);
      assert.equal(
        (await call("/reset-password", { password: "Orbit23!Delta" })).status,
        401,
      );
      assert.equal(
        (await call("/reset-password", undefined, "kk_password_reset=invalid"))
          .status,
        401,
      );
      const recovery = await login(temporary);
      assert.equal(recovery.status, 200);
      assert.equal(
        (
          await call(
            `/admin/players/${player.id}/status`,
            { active: false },
            adminCookie,
            "PUT",
            "admin",
          )
        ).status,
        200,
      );
      assert.equal(
        await db.get(
          "SELECT * FROM password_recoveries WHERE user_id=?",
          player.id,
        ),
        undefined,
      );
      assert.equal(
        (
          await call(
            "/reset-password",
            { password: "Orbit23!Delta" },
            recovery.recovery,
          )
        ).status,
        401,
      );
      assert.equal((await login(temporary)).status, 401);
      assert.equal(
        (
          await call(
            `/admin/players/${player.id}/status`,
            { active: true },
            adminCookie,
            "PUT",
            "admin",
          )
        ).status,
        200,
      );
      assert.equal(
        (await call("/reset-password", undefined, recovery.recovery)).status,
        401,
      );
    },
  );
}
