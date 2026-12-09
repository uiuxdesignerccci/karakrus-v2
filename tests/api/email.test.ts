import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import nodemailer from "nodemailer";
import { build } from "esbuild";
import { startTestServer } from "../helpers/server.ts";

test("absent Gmail credentials disable email without creating a transport", async (t) => {
  const previous = { ...process.env };
  t.after(() => {
    process.env = previous;
  });
  Object.assign(process.env, { GMAIL_USER: " ", GMAIL_APP_PASSWORD: " " });
  const createTransport = t.mock.method(nodemailer, "createTransport", () => {
    throw new Error("No transport should be created.");
  });
  const email = await import(
    new URL("../../server/utils/email.ts?unconfigured", import.meta.url).href
  );
  assert.equal(email.emailConfigured, false);
  assert.throws(
    () =>
      email.sendEmail({
        to: "player@example.com",
        subject: "Test",
        text: "Test",
      }),
    /not configured/,
  );
  assert.equal(createTransport.mock.callCount(), 0);
});

test("Gmail transport is reused, sends OTPs, and removes failed verification codes", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "kara-gmail-test-"));
  const previous = { ...process.env };
  let runtime: any;
  t.after(async () => {
    try {
      await runtime?.db.close();
    } finally {
      process.env = previous;
      rmSync(directory, { recursive: true, force: true });
    }
  });
  Object.assign(process.env, {
    NODE_ENV: "test",
    DATABASE_URL: "",
    DATA_DIR: directory,
    ADMIN_USERNAME: "admin",
    ADMIN_EMAIL: "admin@local.invalid",
    ADMIN_PASSWORD: "MidnightAdmin123!",
    GMAIL_USER: " sender@gmail.com ",
    GMAIL_APP_PASSWORD: "abcd efgh ijkl mnop",
    MAIL_FROM: "",
  });
  const failure = new Error("SMTP authentication failed: private detail");
  let rejectMail = false;
  const sendMail = t.mock.fn(async (message: nodemailer.SendMailOptions) => {
    if (rejectMail) throw failure;
    return { messageId: "gmail-test" };
  });
  const createTransport = t.mock.method(
    nodemailer,
    "createTransport",
    () =>
      ({ sendMail }) as unknown as ReturnType<
        typeof nodemailer.createTransport
      >,
  );
  const log = t.mock.method(console, "log", () => {});
  const bundle = join(directory, "email.mjs");
  await build({
    stdin: {
      contents:
        'export { sendOTP } from "./server/utils/auth"; export { sendTemporaryPassword } from "./server/utils/passwordRecovery"; export { sendEmail, emailConfigured } from "./server/utils/email"; export { db, get, run } from "./server/utils/db"; export { digest, matches } from "./server/utils/security";',
      resolveDir: resolve("."),
    },
    outfile: bundle,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node24",
    external: ["pg-native"],
    plugins: [
      {
        name: "shared-nodemailer-mock",
        setup(builder) {
          builder.onResolve({ filter: /^nodemailer$/ }, () => ({
            path: fileURLToPath(import.meta.resolve("nodemailer")),
            external: true,
          }));
        },
      },
    ],
    banner: {
      js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);',
    },
  });
  runtime = await import(pathToFileURL(bundle).href);
  assert.equal(runtime.emailConfigured, true);
  assert.deepEqual(createTransport.mock.calls[0]!.arguments, [
    {
      service: "gmail",
      auth: { user: "sender@gmail.com", pass: "abcdefghijklmnop" },
    },
  ]);

  const player = await runtime.get(
    "SELECT * FROM users WHERE username='player'",
  );
  await runtime.sendOTP(player);
  const message = sendMail.mock.calls[0]!.arguments[0];
  assert.equal(message.from, "Kara Krus <sender@gmail.com>");
  assert.equal(message.to, player.email);
  assert.equal(message.subject, "Your Kara Krus verification code");
  const code =
    /Your verification code is (\d{6})\. It expires in 10 minutes\./.exec(
      String(message.text),
    )?.[1];
  assert.ok(code);
  const otp = await runtime.get(
    "SELECT * FROM otps WHERE user_id=?",
    player.id,
  );
  assert.equal(otp.code, runtime.digest(code));
  assert.equal(otp.attempts, 0);
  assert.ok(otp.expires > Date.now() + 590000);

  process.env.MAIL_FROM = " Kara Krus <alias@gmail.com> ";
  const customMessage = {
    to: "player@example.com",
    subject: "Test",
    text: "Body",
  };
  assert.deepEqual(await runtime.sendEmail(customMessage), {
    messageId: "gmail-test",
  });
  assert.deepEqual(sendMail.mock.calls[1]!.arguments[0], {
    ...customMessage,
    from: "Kara Krus <alias@gmail.com>",
  });

  await runtime.sendTemporaryPassword(player.email);
  const recoveryMessage = sendMail.mock.calls[2]!.arguments[0];
  assert.equal(recoveryMessage.to, player.email);
  assert.equal(recoveryMessage.subject, "Your Kara Krus temporary password");
  const temporaryPassword = /temporary password is (\S+)\./.exec(
    String(recoveryMessage.text),
  )?.[1];
  assert.ok(temporaryPassword);
  assert.match(String(recoveryMessage.text), /expires in 30 minutes/);
  const recovery = await runtime.get(
    "SELECT * FROM password_recoveries WHERE user_id=?",
    player.id,
  );
  assert.ok(runtime.matches(temporaryPassword, recovery.password));
  assert.equal(recovery.reset_token, null);
  await runtime.sendTemporaryPassword(player.email);
  assert.equal(sendMail.mock.callCount(), 3);
  await runtime.run(
    "UPDATE password_recoveries SET sent=0 WHERE user_id=?",
    player.id,
  );
  const previousRecovery = await runtime.get(
    "SELECT * FROM password_recoveries WHERE user_id=?",
    player.id,
  );

  await runtime.sendOTP(player, "login");
  const pinMessage = sendMail.mock.calls[3]!.arguments[0];
  assert.equal(pinMessage.subject, "Your Kara Krus sign-in PIN");
  assert.match(String(pinMessage.text), /Your sign-in PIN is \d{6}/);
  assert.equal((await runtime.get("SELECT purpose FROM otps WHERE user_id=?", player.id)).purpose, "login");
  assert.match(String(recoveryMessage.text), /Your sign-in email is player@local.invalid/);

  rejectMail = true;
  await assert.rejects(runtime.sendTemporaryPassword(player.email), {
    status: 503,
    message: "Recovery email could not be sent. Please try again shortly.",
  });
  assert.deepEqual(
    await runtime.get(
      "SELECT * FROM password_recoveries WHERE user_id=?",
      player.id,
    ),
    previousRecovery,
  );
  assert.equal(
    (await runtime.get("SELECT password FROM users WHERE id=?", player.id))
      .password,
    player.password,
  );
  await assert.rejects(
    runtime.sendEmail(customMessage),
    (error) => error === failure,
  );
  await assert.rejects(runtime.sendOTP(player), {
    status: 503,
    message:
      "The code email could not be sent. Please try resending shortly.",
  });
  assert.equal(
    await runtime.get("SELECT * FROM otps WHERE user_id=?", player.id),
    undefined,
  );
  assert.equal(createTransport.mock.callCount(), 1);
  assert.equal(log.mock.callCount(), 0);
});

test("public and admin configuration report Gmail status without exposing credentials", async () => {
  for (const configured of [false, true]) {
    const instance = await startTestServer(
      undefined,
      "",
      configured
        ? {
            GMAIL_USER: "sender@gmail.com",
            GMAIL_APP_PASSWORD: "abcdefghijklmnop",
          }
        : {},
    );
    try {
      const publicConfig = await fetch(instance.url + "/api/config");
      assert.equal(publicConfig.status, 200);
      const config = await publicConfig.json();
      assert.equal(config.emailConfigured, configured);
      const login = await fetch(instance.url + "/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-KK-Portal": "admin" },
        body: JSON.stringify({
          email: "admin@local.invalid",
          password: "MidnightAdmin123!",
        }),
      });
      assert.equal(login.status, 200);
      const cookie = login.headers.get("set-cookie")!.split(";")[0]!;
      const settings = await fetch(instance.url + "/api/admin/settings", {
        headers: { cookie, "X-KK-Portal": "admin" },
      });
      assert.equal(settings.status, 200);
      const adminConfig = await settings.json();
      assert.equal(adminConfig.emailConfigured, configured);
      const json = JSON.stringify([config, adminConfig]);
      assert.ok(!json.includes("sender@gmail.com"));
      assert.ok(!json.includes("abcdefghijklmnop"));
    } finally {
      await instance.stop();
    }
  }
});
