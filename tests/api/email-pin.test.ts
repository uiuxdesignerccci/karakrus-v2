import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { join } from "node:path";
import { Database } from "../../server/database/index.ts";
import { digest } from "../../server/utils/security.ts";
import { startTestServer } from "../helpers/server.ts";
import { postgresDatabase } from "../helpers/postgres.ts";

async function setup(t: TestContext, backend: string) {
  let server: Awaited<ReturnType<typeof startTestServer>>, db: Database;
  const close = async () => {
    await db?.close();
    await server?.stop();
  };
  const url = backend === "postgres" ? await postgresDatabase(t, close) : "";
  server = await startTestServer(undefined, url);
  db = new Database({ url, file: join(server.dataDir, "game.sqlite") });
  if (!url) t.after(close);
  const player = (await db.get<{ id: number }>(
    "SELECT id FROM users WHERE email='player@local.invalid'",
  ))!;
  async function call(
    path: string,
    body?: object,
    cookie = "",
    portal = "player",
  ) {
    const response = await fetch(server.url + "/api" + path, {
      method: body ? "POST" : "GET",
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
      header: response.headers.get("set-cookie") || "",
      cookie: response.headers.get("set-cookie")?.split(";")[0] || "",
    };
  }
  async function stored(
    code = "012345",
    purpose = "login",
    expires = Date.now() + 600000,
  ) {
    await db.run("DELETE FROM otps WHERE user_id=?", player.id);
    await db.run(
      "INSERT INTO otps(user_id,code,expires,attempts,sent,purpose) VALUES(?,?,?,0,?,?)",
      player.id,
      digest(code),
      expires,
      Date.now(),
      purpose,
    );
  }
  function sentPin() {
    const matches = [
      ...server.output().matchAll(/player@local.invalid: sign-in PIN (\d{6})/g),
    ];
    assert.ok(matches.length, server.output());
    return matches.at(-1)![1]!;
  }
  return { call, db, player, stored, sentPin, server };
}

for (const backend of ["sqlite", "postgres"]) {
  const options = {
    skip: backend === "postgres" && !process.env.TEST_DATABASE_URL,
  };
  test(
    `${backend}: email-only registration and password login preserve accounts`,
    options,
    async (t) => {
      const { call, db, server } = await setup(t, backend);
      assert.equal(
        (
          await call("/login", {
            username: "player",
            password: "MidnightPlayer123!",
          })
        ).status,
        401,
      );
      const login = await call("/login", {
        email: "  PLAYER@LOCAL.INVALID ",
        password: "MidnightPlayer123!",
      });
      assert.equal(login.status, 200);
      assert.equal(login.data.user.email, "player@local.invalid");
      assert.equal("username" in login.data.user, false);
      assert.equal(
        (await call("/login-otp/request", { email: "not-an-email" })).status,
        400,
      );
      const input = {
        firstName: "Mia",
        lastName: "Cruz",
        birthdate: "1990-01-01",
        email: "  MIA@EXAMPLE.COM ",
        password: "Orbit23!Delta",
      };
      const signup = await call("/register", input);
      assert.equal(signup.status, 201);
      assert.deepEqual(signup.data, {
        needsVerification: true,
        email: "mia@example.com",
      });
      const record = (await db.get<{ username: string; verified: number }>(
        "SELECT username,verified FROM users WHERE email='mia@example.com'",
      ))!;
      assert.match(record.username, /^[a-f0-9-]{36}$/);
      assert.equal(record.verified, 0);
      const duplicate = await call("/register", {
        ...input,
        email: "mia@example.com",
      });
      assert.equal(duplicate.status, 400);
      const code = /mia@example.com: verification code (\d{6})/.exec(
        server.output(),
      )![1];
      const verified = await call("/verify", {
        email: " MIA@EXAMPLE.COM ",
        code,
      });
      assert.equal(verified.status, 200);
      assert.equal("username" in verified.data.user, false);
      assert.equal(
        (await call("/verify", { email: "mia@example.com", code })).status,
        400,
      );
      assert.equal(
        (
          await call(
            "/login",
            { email: "admin@local.invalid", password: "MidnightAdmin123!" },
            "",
            "admin",
          )
        ).status,
        200,
      );
    },
  );

  test(
    `${backend}: PIN request validates existing active players and enforces cooldown and throttling`,
    options,
    async (t) => {
      const { call, db, player, sentPin } = await setup(t, backend);
      for (const email of ["missing@example.com", "admin@local.invalid"]) {
        const result = await call("/login-otp/request", { email });
        assert.equal(result.status, 400);
        assert.deepEqual(result.data, {
          error: "No player account is registered with this email.",
        });
        assert.equal(result.header, "");
      }
      await db.run("UPDATE users SET active=0 WHERE id=?", player.id);
      const blocked = await call("/login-otp/request", {
        email: "player@local.invalid",
      });
      assert.equal(blocked.status, 403);
      assert.deepEqual(blocked.data, { error: "Your account is blocked." });
      assert.equal(
        await db.get("SELECT * FROM otps WHERE user_id=?", player.id),
        undefined,
      );
      await db.run("UPDATE users SET active=1 WHERE id=?", player.id);
      assert.equal(
        (await call("/login-otp/request", { email: " PLAYER@LOCAL.INVALID " }))
          .status,
        200,
      );
      const before = await db.get(
        "SELECT * FROM otps WHERE user_id=?",
        player.id,
      );
      const code = sentPin();
      assert.equal((before as { code: string }).code, digest(code));
      const cooldown = await call("/login-otp/request", {
        email: "player@local.invalid",
      });
      assert.equal(cooldown.status, 400);
      assert.deepEqual(cooldown.data, {
        error: "Wait one minute before requesting a new code.",
      });
      assert.deepEqual(
        await db.get("SELECT * FROM otps WHERE user_id=?", player.id),
        before,
      );
      assert.equal(
        (await call("/login-otp/request", { email: "player@local.invalid" }))
          .status,
        429,
      );
    },
  );

  test(
    `${backend}: PIN sign-in verifies email and preserves session conflicts and remember-me`,
    options,
    async (t) => {
      const { call, db, player, stored } = await setup(t, backend);
      const first = await call("/login", {
        email: "player@local.invalid",
        password: "MidnightPlayer123!",
      });
      await db.run("UPDATE users SET verified=0 WHERE id=?", player.id);
      await stored();
      const credentials = {
        email: " PLAYER@LOCAL.INVALID ",
        code: "012345",
        rememberMe: true,
      };
      const conflict = await call("/login-otp/verify", credentials);
      assert.equal(conflict.status, 409);
      assert.ok(conflict.data.sessionConflict.id);
      assert.ok(await db.get("SELECT * FROM otps WHERE user_id=?", player.id));
      assert.equal(
        (await db.get<{ verified: number }>(
          "SELECT verified FROM users WHERE id=?",
          player.id,
        ))!.verified,
        0,
      );
      const signedIn = await call("/login-otp/verify", {
        ...credentials,
        replaceSessionId: conflict.data.sessionConflict.id,
      });
      assert.equal(signedIn.status, 200);
      assert.match(signedIn.header, /Max-Age=2592000/i);
      assert.equal("username" in signedIn.data.user, false);
      assert.equal(
        (await db.get<{ verified: number }>(
          "SELECT verified FROM users WHERE id=?",
          player.id,
        ))!.verified,
        1,
      );
      assert.equal(
        await db.get("SELECT * FROM otps WHERE user_id=?", player.id),
        undefined,
      );
      assert.equal(
        (await call("/me", undefined, first.cookie)).data.user,
        null,
      );
      assert.equal(
        (await db.get<{ end_reason: string }>(
          "SELECT end_reason FROM session_history WHERE session_id=?",
          conflict.data.sessionConflict.id,
        ))!.end_reason,
        "replaced",
      );
      assert.equal((await call("/login-otp/verify", credentials)).status, 400);
      await stored();
      const current = await call(
        "/login-otp/verify",
        { ...credentials, rememberMe: false },
        signedIn.cookie,
      );
      assert.equal(current.status, 200);
      assert.doesNotMatch(current.header, /Max-Age|Expires=/i);
      const row = (await db.get<{ expires: number }>(
        "SELECT expires FROM sessions WHERE user_id=?",
        player.id,
      ))!;
      assert.ok(Math.abs(row.expires - Date.now() - 7 * 86400000) < 10000);
    },
  );

  test(
    `${backend}: PIN verification rejects wrong purposes, expired/exhausted codes and blocked players`,
    options,
    async (t) => {
      const { call, db, player, stored } = await setup(t, backend);
      const body = { email: "player@local.invalid", code: "012345" };
      await stored("012345", "verify");
      assert.equal((await call("/login-otp/verify", body)).status, 400);
      await stored();
      assert.equal((await call("/verify", body)).status, 400);
      assert.equal(
        (await call("/login-otp/verify", { ...body, code: 12345 })).status,
        400,
      );
      assert.equal(
        (await call("/login-otp/verify", { ...body, rememberMe: "true" }))
          .status,
        400,
      );
      assert.equal(
        (await call("/login-otp/verify", body, "", "admin")).status,
        403,
      );
      await stored("012345", "login", Date.now() - 1);
      assert.equal((await call("/login-otp/verify", body)).status, 400);
      await stored();
      await db.run("UPDATE users SET active=0 WHERE id=?", player.id);
      assert.equal((await call("/login-otp/verify", body)).status, 400);
      await db.run("UPDATE users SET active=1 WHERE id=?", player.id);
      for (let i = 0; i < 3; i++)
        assert.equal(
          (await call("/login-otp/verify", { ...body, code: "999999" })).status,
          400,
        );
      assert.equal(
        (await db.get<{ attempts: number }>(
          "SELECT attempts FROM otps WHERE user_id=?",
          player.id,
        ))!.attempts,
        3,
      );
      await db.run("UPDATE otps SET attempts=5 WHERE user_id=?", player.id);
      assert.equal((await call("/login-otp/verify", body)).status, 400);
      assert.equal((await call("/login-otp/verify", body)).status, 429);
      assert.equal(
        await db.get("SELECT * FROM sessions WHERE user_id=?", player.id),
        undefined,
      );
    },
  );

  test(
    `${backend}: five incorrect PINs lock the code and a replacement invalidates the old code`,
    options,
    async (t) => {
      const { call, db, player, stored, sentPin } = await setup(t, backend);
      await stored();
      const body = { email: "player@local.invalid", code: "012345" };
      for (let i = 0; i < 5; i++)
        assert.equal(
          (await call("/login-otp/verify", { ...body, code: "999999" })).status,
          400,
        );
      assert.equal((await call("/login-otp/verify", body)).status, 400);
      assert.equal(
        (await db.get<{ attempts: number }>(
          "SELECT attempts FROM otps WHERE user_id=?",
          player.id,
        ))!.attempts,
        5,
      );
      await db.run("UPDATE otps SET sent=0 WHERE user_id=?", player.id);
      assert.equal(
        (await call("/login-otp/request", { email: body.email })).status,
        200,
      );
      const replacement = sentPin();
      if (replacement !== body.code)
        assert.equal((await call("/login-otp/verify", body)).status, 400);
      assert.equal(
        (await call("/login-otp/verify", { ...body, code: replacement }))
          .status,
        200,
      );
    },
  );

  test(
    `${backend}: simultaneous PIN submissions issue only one session`,
    options,
    async (t) => {
      const { call, db, player, stored } = await setup(t, backend);
      await db.run("UPDATE users SET verified=0 WHERE id=?", player.id);
      await stored();
      const results = await Promise.all(
        [1, 2].map(() =>
          call("/login-otp/verify", {
            email: "player@local.invalid",
            code: "012345",
          }),
        ),
      );
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 400]);
      assert.equal(
        (await db.get<{ n: number }>(
          "SELECT COUNT(*) n FROM session_history WHERE user_id=?",
          player.id,
        ))!.n,
        1,
      );
    },
  );
}
