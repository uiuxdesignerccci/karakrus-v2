import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

for (const scenario of [
  {
    name: "production refuses startup without email configuration and strong credentials",
    env: { ADMIN_PASSWORD: "" },
    pattern:
      /Production requires GMAIL_USER, GMAIL_APP_PASSWORD, and ADMIN_PASSWORD/,
  },
  {
    name: "production refuses startup without Gmail credentials even with a strong administrator password",
    env: { ADMIN_PASSWORD: "a-strong-admin-password" },
    pattern:
      /Production requires GMAIL_USER, GMAIL_APP_PASSWORD, and ADMIN_PASSWORD/,
  },
  {
    name: "development rejects a Gmail user without an App Password",
    env: { NODE_ENV: "development", GMAIL_USER: "test@gmail.com" },
    pattern: /Set both GMAIL_USER and GMAIL_APP_PASSWORD/,
  },
  {
    name: "development rejects an App Password without a Gmail user",
    env: { NODE_ENV: "development", GMAIL_APP_PASSWORD: "abcdefghijklmnop" },
    pattern: /Set both GMAIL_USER and GMAIL_APP_PASSWORD/,
  },
  {
    name: "production rejects a weak administrator password with complete Gmail credentials",
    env: {
      GMAIL_USER: "test@gmail.com",
      GMAIL_APP_PASSWORD: "abcdefghijklmnop",
      ADMIN_PASSWORD: "short",
    },
    pattern:
      /Production requires GMAIL_USER, GMAIL_APP_PASSWORD, and ADMIN_PASSWORD/,
  },
  {
    name: "production requires PostgreSQL even with valid mail configuration",
    env: {
      GMAIL_USER: "test@gmail.com",
      GMAIL_APP_PASSWORD: "abcdefghijklmnop",
      ADMIN_PASSWORD: "a-strong-admin-password",
    },
    pattern: /Production requires DATABASE_URL/,
  },
  {
    name: "an unavailable PostgreSQL server fails startup without SQLite fallback",
    env: {
      NODE_ENV: "test",
      DATABASE_URL: "postgresql://postgres:test@127.0.0.1:1/unavailable",
    },
    pattern: /ECONNREFUSED/,
  },
]) {
  test(scenario.name, async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "kara-nuxt-production-"));
    const child = spawn(process.execPath, [".output/server/index.mjs"], {
      env: {
        ...process.env,
        NODE_ENV: "production",
        DATABASE_URL: "",
        GMAIL_USER: "",
        GMAIL_APP_PASSWORD: "",
        MAIL_FROM: "",
        DATA_DIR: dataDir,
        ...scenario.env,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    child.stdout.on("data", (chunk) => {
      output += chunk;
    });
    child.stderr.on("data", (chunk) => {
      output += chunk;
    });
    const fallback = setTimeout(() => child.kill("SIGKILL"), 15000);
    try {
      const code = await new Promise<number | null>((resolve) =>
        child.once("exit", resolve),
      );
      assert.notEqual(code, 0);
      assert.notEqual(child.signalCode, "SIGKILL", output);
      assert.match(output, scenario.pattern);
      assert.equal(existsSync(join(dataDir, "game.sqlite")), false);
    } finally {
      clearTimeout(fallback);
      rmSync(dataDir, { recursive: true, force: true });
    }
  });
}
