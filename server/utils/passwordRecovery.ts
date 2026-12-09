import { randomBytes } from "node:crypto";
import { deleteCookie, getCookie, setCookie, type H3Event } from "h3";
import { generateRegistrationPassword } from "../../shared/utils/registration";
import type { UserRecord } from "../types/records";
import { get, getForUpdate, run, transaction } from "./db";
import { emailConfigured, sendEmail } from "./email";
import { digest, hash, matches, production } from "./security";
import { endUserSessions } from "./sessions";
import { fail } from "./errors";

export interface PasswordRecoveryRecord {
  user_id: number;
  password: string;
  expires: number;
  sent: number;
  reset_token: string | null;
}

const recoveryCookie = "kk_password_reset";
// Include page requests so server rendering can validate recovery on refresh.
const cookiePath = "/";
export const recoveryUnavailable =
  "Password recovery expired or unavailable. Request a new temporary password.";

export async function sendTemporaryPassword(email: string) {
  await transaction(async () => {
    const user = await getForUpdate<UserRecord>(
      "SELECT * FROM users WHERE lower(email)=lower(?) AND role='player' AND active=1 AND verified=1",
      email,
    );
    if (!user) return;
    const previous = await get<PasswordRecoveryRecord>(
      "SELECT * FROM password_recoveries WHERE user_id=?",
      user.id,
    );
    // Keep the public response identical when an account is cooling down.
    if (previous && Date.now() - previous.sent < 60_000) return;
    const password = generateRegistrationPassword({
      firstName: user.first_name,
      lastName: user.last_name,
      birthdate: user.birthdate,
    });
    const stored = hash(password);
    if (emailConfigured) {
      try {
        await sendEmail({
          to: user.email,
          subject: "Your Kara Krus temporary password",
          text: `Your sign-in email is ${user.email}.\nYour temporary password is ${password}.\nIt expires in 30 minutes. Sign in with it, then choose a new secure password before continuing.\nIf you did not request this, your existing password still works until the temporary password is used.`,
        });
      } catch {
        fail(
          "Recovery email could not be sent. Please try again shortly.",
          503,
        );
      }
    } else {
      console.log(
        `[Development email] ${user.email}: temporary password ${password} (30 minutes)`,
      );
    }
    const now = Date.now();
    await run(
      "INSERT INTO password_recoveries(user_id,password,expires,sent,reset_token) VALUES(?,?,?,?,NULL) ON CONFLICT(user_id) DO UPDATE SET password=excluded.password,expires=excluded.expires,sent=excluded.sent,reset_token=NULL",
      user.id,
      stored,
      now + 30 * 60_000,
      now,
    );
  });
}

// The caller holds the user lock; no normal session is issued for this login.
export async function loginWithTemporaryPassword(
  event: H3Event,
  user: UserRecord,
  password: string,
) {
  const recovery = await getForUpdate<PasswordRecoveryRecord>(
    "SELECT * FROM password_recoveries WHERE user_id=?",
    user.id,
  );
  if (
    !recovery ||
    recovery.reset_token ||
    recovery.expires <= Date.now() ||
    !matches(password, recovery.password)
  )
    return false;

  const token = randomBytes(32).toString("hex");
  await run(
    "UPDATE password_recoveries SET reset_token=? WHERE user_id=?",
    digest(token),
    user.id,
  );
  // Disable the old password without making the temporary password a normal credential.
  await run(
    "UPDATE users SET password=? WHERE id=?",
    hash(randomBytes(32).toString("hex")),
    user.id,
  );
  await endUserSessions(user.id, "password_reset");
  deleteCookie(event, "kk_session", { path: "/" });
  setCookie(event, recoveryCookie, token, {
    httpOnly: true,
    secure: production,
    sameSite: "lax",
    path: cookiePath,
    maxAge: Math.max(1, Math.floor((recovery.expires - Date.now()) / 1000)),
  });
  return true;
}

export async function passwordRecovery(event: H3Event) {
  const token = getCookie(event, recoveryCookie);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) fail(recoveryUnavailable, 401);
  const recovery = await get<PasswordRecoveryRecord>(
    "SELECT r.* FROM password_recoveries r JOIN users u ON u.id=r.user_id WHERE r.reset_token=? AND r.expires>? AND u.role='player' AND u.active=1 AND u.verified=1",
    digest(token),
    Date.now(),
  );
  if (!recovery) fail(recoveryUnavailable, 401);
  return recovery;
}

export function clearRecoveryCookie(event: H3Event) {
  deleteCookie(event, recoveryCookie, { path: cookiePath });
}
