import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as delay } from "node:timers/promises";

export async function startTestServer(
  dataDir = mkdtempSync(join(tmpdir(), "kara-nuxt-test-")),
  databaseUrl = "",
  extraEnv: Record<string, string> = {},
) {
  const probe = createServer();
  await new Promise<void>((resolve, reject) => {
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", resolve);
  });
  const address = probe.address();
  if (!address || typeof address === "string")
    throw new Error("Cannot allocate test port.");
  const port = address.port;
  await new Promise<void>((resolve, reject) =>
    probe.close((error) => (error ? reject(error) : resolve())),
  );
  const child = spawn(process.execPath, [".output/server/index.mjs"], {
    env: {
      ...process.env,
      NODE_ENV: "test",
      DATABASE_URL: databaseUrl,
      DATA_DIR: dataDir,
      PORT: String(port),
      HOST: "127.0.0.1",
      GMAIL_USER: "",
      GMAIL_APP_PASSWORD: "",
      MAIL_FROM: "",
      ADMIN_USERNAME: "admin",
      ADMIN_EMAIL: "admin@local.invalid",
      ADMIN_PASSWORD: "MidnightAdmin123!",
      COIN_DETECTOR_URL: "",
      COIN_DETECTOR_TOKEN: "",
      SESSION_TRUSTED_PROXIES: "",
      VAPID_PUBLIC_KEY: "",
      VAPID_PRIVATE_KEY: "",
      VAPID_SUBJECT: "",
      XENDIT_PURCHASES_ENABLED: "false",
      XENDIT_MODE: "test",
      CREDIT_WALLET_MODE: "demo",
      XENDIT_LIVE_APPROVED: "false",
      XENDIT_SECRET_KEY: "",
      XENDIT_WEBHOOK_TOKEN: "",
      XENDIT_BUSINESS_ID: "",
      XENDIT_RETURN_ORIGIN: "",
      XENDIT_BUNDLE_FEES: "{}",
      XENDIT_CHANNELS: "[]",
      XENDIT_TEST_API_URL: "",
      ...extraEnv,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.on("data", (chunk) => {
    output += String(chunk);
  });
  child.stderr.on("data", (chunk) => {
    output += String(chunk);
  });
  const url = `http://127.0.0.1:${port}`;
  async function stop(removeData = true) {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = new Promise<void>((resolve) =>
        child.once("exit", () => resolve()),
      );
      child.kill("SIGTERM");
      const fallback = setTimeout(() => child.kill("SIGKILL"), 7000);
      try {
        await exited;
      } finally {
        clearTimeout(fallback);
      }
    }
    if (removeData) rmSync(dataDir, { recursive: true, force: true });
  }
  for (let attempt = 0; attempt < 150; attempt++) {
    if (child.exitCode !== null || child.signalCode !== null) {
      await stop();
      throw new Error("Test server failed: " + output);
    }
    try {
      if ((await fetch(url + "/api/health")).ok)
        return { url, dataDir, child, stop, output: () => output };
    } catch {
      /* Server has not bound its listening port yet. */
    }
    await delay(100);
  }
  await stop();
  throw new Error("Test server startup timed out: " + output);
}
