import type { H3Event } from "h3";
import type { OtpRecord, UserRecord } from "../types/records";
import { get, getForUpdate, run, transaction } from "./db";
import { sendOTP } from "./auth";
import { completeLogin, loginLocation, type LoginOptions } from "./login";
import { digest } from "./security";
import { fail } from "./errors";
import { broadcast } from "./events";

export function authEmail(value: unknown) {
  if (
    typeof value !== "string" ||
    value.length > 200 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
  )
    fail("Enter a valid email address.");
  return value.trim().toLowerCase();
}

function playerPortal(event: H3Event) {
  if (event.context.sessionName !== "kk_session")
    fail("Use the player portal for one-time PIN sign-in.", 403);
}

export async function requestEmailCode(
  event: H3Event,
  email: string,
  purpose: OtpRecord["purpose"],
) {
  playerPortal(event);
  await transaction(async () => {
    const user = await getForUpdate<UserRecord>(
      "SELECT * FROM users WHERE lower(email)=? AND role='player'",
      email,
    );
    if (purpose === "login") {
      if (!user) fail("No player account is registered with this email.");
      if (!user.active) fail("Your account is blocked.", 403);
    }
    if (!user || !user.active || (purpose === "verify" && user.verified))
      return;
    const previous = await get<OtpRecord>(
      "SELECT * FROM otps WHERE user_id=?",
      user.id,
    );
    if (previous && Date.now() - previous.sent < 60_000)
      fail("Wait one minute before requesting a new code.");
    await sendOTP(user, purpose);
  });
  return { ok: true };
}

export async function verifyEmailCode(
  event: H3Event,
  purpose: OtpRecord["purpose"],
  body: LoginOptions & { email: string; code: string },
) {
  playerPortal(event);
  const email = authEmail(body.email);
  if (typeof body.code !== "string" || !/^\d{6}$/.test(body.code))
    fail("Enter the 6-digit code.");
  if (body.rememberMe !== undefined && typeof body.rememberMe !== "boolean")
    fail("Save login info must be a boolean.");
  const candidate = await get<{ id: number }>(
    "SELECT u.id FROM users u JOIN otps o ON o.user_id=u.id WHERE lower(u.email)=? AND u.role='player' AND u.active=1 AND o.purpose=? AND o.code=? AND o.expires>? AND o.attempts<5",
    email,
    purpose,
    digest(body.code),
    Date.now(),
  );
  const location = candidate
    ? await loginLocation(event, candidate.id, body.replaceSessionId)
    : null;
  const outcome = await transaction(async () => {
    const user = await getForUpdate<UserRecord>(
      "SELECT * FROM users WHERE lower(email)=? AND role='player' AND active=1",
      email,
    );
    const otp =
      user &&
      (await getForUpdate<OtpRecord>(
        "SELECT * FROM otps WHERE user_id=?",
        user.id,
      ));
    if (
      !user ||
      !otp ||
      otp.purpose !== purpose ||
      otp.expires <= Date.now() ||
      otp.attempts >= 5 ||
      (purpose === "verify" && user.verified)
    )
      return { error: "Code expired or unavailable. Request a new code." };
    if (digest(body.code) !== otp.code) {
      await run("UPDATE otps SET attempts=attempts+1 WHERE user_id=?", user.id);
      return { error: "Incorrect verification code." };
    }
    const result = await completeLogin(event, user, body, location);
    if ("user" in result) {
      await run("UPDATE users SET verified=1 WHERE id=?", user.id);
      await run("DELETE FROM otps WHERE user_id=?", user.id);
    }
    return result;
  });
  if ("sessionConflict" in outcome) return outcome;
  if (!("user" in outcome)) fail(outcome.error);
  broadcast();
  return outcome;
}
