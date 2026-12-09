import type { UserRecord } from "../types/records";
import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { getHeader, setCookie, type H3Event } from "h3";
import { emailConfigured, sendEmail } from "./email";
import { getForUpdate, run } from "./db";
import { digest, production } from "./security";
import { fail } from "./errors";
import { endUserSessions } from "./sessions";
export const limit = new Map<
  string,
  {
    count: number;
    until: number;
  }
>();
export function throttle(event: H3Event, key: string, max = 15) {
  const id = key + ":" + event.node.req.socket.remoteAddress;
  const now = Date.now();
  const entry = limit.get(id);
  const state =
    entry && entry.until > now
      ? entry
      : {
          count: 0,
          until: now + 60000,
        };
  limit.set(id, state);
  if (++state.count > max)
    fail("Too many attempts. Try again in a minute.", 429);
}
export async function session(
  event: H3Event,
  userId: number,
  location: string | null = null,
  rememberMe?: boolean,
) {
  // Every issuer holds the account lock until its transaction commits.
  const user = await getForUpdate<UserRecord>(
    "SELECT * FROM users WHERE id=? AND active=1",
    userId,
  );
  if (!user) fail("Please sign in to continue.", 401);
  const token = randomBytes(32).toString("hex");
  const name = user.role === "admin" ? "kk_admin_session" : "kk_session";
  const now = Date.now();
  const expires = now + sessionLifetime(rememberMe) * 1000;
  await endUserSessions(userId, "expired", undefined, true);
  const agent = (getHeader(event, "user-agent") || "").slice(0, 512);
  const browser = /Edg\//.test(agent)
    ? "Edge"
    : /Firefox\//.test(agent)
      ? "Firefox"
      : /Chrome\//.test(agent)
        ? "Chrome"
        : /Safari\//.test(agent)
          ? "Safari"
          : "Unknown browser";
  const device = /Android/.test(agent)
    ? "Android"
    : /iPhone|iPad/.test(agent)
      ? "iOS"
      : /Windows/.test(agent)
        ? "Windows"
        : /Macintosh|Mac OS/.test(agent)
          ? "macOS"
          : /Linux/.test(agent)
            ? "Linux"
            : "Unknown device";
  const id = randomUUID();
  const label = `${browser} on ${device}`;
  await run(
    "INSERT INTO sessions(token,user_id,expires,id,device,created,last_seen,location) VALUES(?,?,?,?,?,?,?,?)",
    digest(token),
    userId,
    expires,
    id,
    label,
    now,
    now,
    location,
  );
  await run(
    "INSERT INTO session_history(session_id,user_id,device,location,created,last_seen,expires) VALUES(?,?,?,?,?,?,?)",
    id,
    userId,
    label,
    location,
    now,
    now,
    expires,
  );
  setSessionCookie(event, name, token, rememberMe);
}
export function sessionLifetime(rememberMe?: boolean) {
  return (rememberMe === true ? 30 : 7) * 86400;
}
export function setSessionCookie(
  event: H3Event,
  name: string,
  token: string,
  rememberMe?: boolean,
) {
  setCookie(event, name, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: production,
    maxAge: rememberMe === false ? undefined : sessionLifetime(rememberMe),
    path: "/",
  });
}
export async function sendOTP(
  user: UserRecord,
  purpose: "verify" | "login" = "verify",
) {
  const code = String(randomInt(0, 1000000)).padStart(6, "0");
  const label = purpose === "login" ? "sign-in PIN" : "verification code";
  await run(
    "INSERT INTO otps(user_id,code,expires,attempts,sent,purpose) VALUES(?,?,?,0,?,?) ON CONFLICT(user_id) DO UPDATE SET code=excluded.code,expires=excluded.expires,attempts=0,sent=excluded.sent,purpose=excluded.purpose",
    user.id,
    digest(code),
    Date.now() + 600000,
    Date.now(),
    purpose,
  );
  if (emailConfigured) {
    try {
      await sendEmail({
        to: user.email,
        subject: `Your Kara Krus ${label}`,
        text: `Your ${label} is ${code}. It expires in 10 minutes.`,
      });
    } catch {
      await run(
        "DELETE FROM otps WHERE user_id=? AND code=?",
        user.id,
        digest(code),
      );
      fail(
        "The code email could not be sent. Please try resending shortly.",
        503,
      );
    }
  } else
    console.log(
      `[Development email] ${user.email}: ${label} ${code} (10 minutes)`,
    );
}
