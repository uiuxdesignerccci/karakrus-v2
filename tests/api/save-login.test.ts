import assert from "node:assert/strict";
import { test } from "node:test";
import { join } from "node:path";
import { Database } from "../../server/database/index.ts";
import { startTestServer } from "../helpers/server.ts";
import { postgresDatabase } from "../helpers/postgres.ts";

const day = 86400000;
for (const backend of ["sqlite", "postgres"] as const) {
  for (const portal of ["player", "admin"] as const) {
    test(
      `${backend}: ${portal} saved login persistence, history and revocation`,
      { skip: backend === "postgres" && !process.env.TEST_DATABASE_URL },
      async (t) => {
        let server: Awaited<ReturnType<typeof startTestServer>>;
        let db: Database;
        const close = async () => {
          await db?.close();
          await server?.stop();
        };
        const url =
          backend === "postgres" ? await postgresDatabase(t, close) : "";
        server = await startTestServer(undefined, url);
        db = new Database({ url, file: join(server.dataDir, "game.sqlite") });
        if (!url) t.after(close);
        const credentials =
          portal === "admin"
            ? { email: "admin@local.invalid", password: "MidnightAdmin123!" }
            : { email: "player@local.invalid", password: "MidnightPlayer123!" };
        const name = portal === "admin" ? "kk_admin_session" : "kk_session";
        async function call(
          path: string,
          body?: object,
          cookie = "",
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
          const header =
            response.headers
              .getSetCookie()
              .find((value) => value.startsWith(name + "=")) || "";
          return {
            status: response.status,
            data,
            header,
            cookie: header.split(";")[0]!,
          };
        }
        function checkCookie(header: string, days?: number) {
          assert.match(header, new RegExp(`^${name}=[a-f0-9]{64};`));
          assert.match(header, /; HttpOnly/i);
          assert.match(header, /; SameSite=Lax/i);
          assert.match(header, /; Path=\//i);
          assert.doesNotMatch(header, /; Secure/i); // Test server uses HTTP.
          if (days)
            assert.match(
              header,
              new RegExp(`; Max-Age=${days * 86400}(?:;|$)`, "i"),
            );
          else assert.doesNotMatch(header, /; (Max-Age|Expires)=/i);
        }
        async function checkExpiry(userId: number, days: number) {
          const row = (await db.get<{
            id: string;
            created: number;
            expires: number;
          }>(
            "SELECT id,created,expires FROM sessions WHERE user_id=?",
            userId,
          ))!;
          assert.ok(Math.abs(row.expires - Date.now() - days * day) < 10000);
          const history = (await db.get<{
            expires: number;
            ended: number | null;
          }>(
            "SELECT expires,ended FROM session_history WHERE session_id=?",
            row.id,
          ))!;
          assert.equal(history.expires, row.expires);
          assert.equal(history.ended, null);
          return row;
        }

        for (const rememberMe of [null, "true", "false", 0, 1, [], {}]) {
          const invalid = await call("/login", { ...credentials, rememberMe });
          assert.equal(invalid.status, 400);
          assert.equal(invalid.header, "");
        }
        const saved = await call("/login", {
          ...credentials,
          rememberMe: true,
        });
        assert.equal(saved.status, 200);
        checkCookie(saved.header, 30);
        const userId = saved.data.user.id;
        const original = await checkExpiry(userId, 30);
        const repeated = await call("/login", credentials, saved.cookie);
        assert.equal(repeated.status, 200);
        assert.equal(repeated.header, "");
        assert.equal((await checkExpiry(userId, 30)).expires, original.expires);

        const failed = await call(
          "/login",
          { ...credentials, password: "wrong", rememberMe: false },
          saved.cookie,
        );
        assert.equal(failed.status, 401);
        assert.equal(failed.header, "");
        assert.equal((await checkExpiry(userId, 30)).expires, original.expires);
        for (const rememberMe of [false, true]) {
          const changed = await call(
            "/login",
            { ...credentials, rememberMe },
            saved.cookie,
          );
          assert.equal(changed.status, 200);
          assert.equal(changed.cookie, saved.cookie);
          checkCookie(changed.header, rememberMe ? 30 : undefined);
          const current = await checkExpiry(userId, rememberMe ? 30 : 7);
          assert.equal(current.id, original.id);
          assert.equal(current.created, original.created);
          assert.equal(
            (await db.get<{ n: number }>(
              "SELECT COUNT(*) n FROM session_history WHERE user_id=?",
              userId,
            ))!.n,
            1,
          );
        }

        const conflict = await call("/login", {
          ...credentials,
          rememberMe: false,
        });
        assert.equal(conflict.status, 409);
        assert.equal(conflict.header, "");
        await checkExpiry(userId, 30);
        const replacement = await call("/login", {
          ...credentials,
          rememberMe: false,
          replaceSessionId: conflict.data.sessionConflict.id,
        });
        assert.equal(replacement.status, 200);
        checkCookie(replacement.header);
        assert.notEqual(replacement.cookie, saved.cookie);
        const replaced = await checkExpiry(userId, 7);
        assert.notEqual(replaced.id, original.id);
        assert.equal(
          (await call("/me", undefined, saved.cookie)).data.user,
          null,
        );
        assert.equal(
          (await db.get<{ end_reason: string }>(
            "SELECT end_reason FROM session_history WHERE session_id=?",
            original.id,
          ))!.end_reason,
          "replaced",
        );
        assert.equal(
          (await db.get<{ n: number }>(
            "SELECT COUNT(*) n FROM sessions WHERE user_id=?",
            userId,
          ))!.n,
          1,
        );

        assert.equal(
          (await call("/logout", {}, replacement.cookie)).status,
          200,
        );
        assert.equal(
          (await call("/me", undefined, replacement.cookie)).data.user,
          null,
        );
        const legacy = await call("/login", credentials);
        assert.equal(legacy.status, 200);
        checkCookie(legacy.header, 7);
        const legacySession = await checkExpiry(userId, 7);
        assert.equal(
          (
            await call(
              `/sessions/${legacySession.id}`,
              undefined,
              legacy.cookie,
              "DELETE",
            )
          ).status,
          200,
        );
        assert.equal(
          (await call("/me", undefined, legacy.cookie)).data.user,
          null,
        );

        const freshUnchecked = await call("/login", {
          ...credentials,
          rememberMe: false,
        });
        assert.equal(freshUnchecked.status, 200);
        checkCookie(freshUnchecked.header);
        await checkExpiry(userId, 7);
        await call("/logout", {}, freshUnchecked.cookie);
        const expiring = await call("/login", {
          ...credentials,
          rememberMe: true,
        });
        checkCookie(expiring.header, 30);
        await db.run(
          "UPDATE sessions SET expires=? WHERE user_id=?",
          Date.now() - 1,
          userId,
        );
        assert.equal(
          (await call("/me", undefined, expiring.cookie)).data.user,
          null,
        );
      },
    );
  }
}
