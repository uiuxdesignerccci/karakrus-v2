import { setResponseStatus, type H3Event } from "h3";
import type { UserRecord } from "../types/records";
import { get, run } from "./db";
import { session, sessionLifetime, setSessionCookie } from "./auth";
import { endUserSessions, safeSession, type SessionRecord } from "./sessions";
import { getSessionLocation } from "./sessionLocation";
import { safeUser } from "./user";
import { writeAudit } from "./audit";

export interface LoginOptions {
  rememberMe?: boolean;
  replaceSessionId?: string;
}

export async function loginLocation(
  event: H3Event,
  userId: number,
  replaceSessionId?: string,
) {
  const existing = await get<SessionRecord>(
    "SELECT * FROM sessions WHERE user_id=? AND expires>?",
    userId,
    Date.now(),
  );
  return !existing ||
    (!safeSession(existing, event).current && replaceSessionId === existing.id)
    ? getSessionLocation(event)
    : null;
}

// The caller holds the account lock for credential validation and session issuance.
export async function completeLogin(
  event: H3Event,
  u: UserRecord,
  body: LoginOptions,
  location: string | null,
) {
  const admin = event.context.sessionName === "kk_admin_session";
  const existing = await get<SessionRecord>(
    "SELECT * FROM sessions WHERE user_id=? AND expires>?",
    u.id,
    Date.now(),
  );
  if (existing && !safeSession(existing, event).current) {
    if (body.replaceSessionId !== existing.id) {
      if (admin)
        await writeAudit(u.id, null, "Staff sign-in", {
          outcome: "failure",
          status: 409,
          reason: "An active session must be ended before signing in.",
        });
      setResponseStatus(event, 409);
      return {
        error: "This account is already signed in.",
        sessionConflict: safeSession(existing, event),
      };
    }
    await endUserSessions(u.id, "replaced");
    if (admin) await writeAudit(u.id, null, "Replaced previous staff session");
  }
  if (!existing || !safeSession(existing, event).current)
    await session(event, u.id, location, body.rememberMe);
  else if (body.rememberMe !== undefined) {
    const expires = Date.now() + sessionLifetime(body.rememberMe) * 1000;
    await run("UPDATE sessions SET expires=? WHERE id=?", expires, existing.id);
    await run(
      "UPDATE session_history SET expires=? WHERE session_id=? AND ended IS NULL",
      expires,
      existing.id,
    );
    setSessionCookie(
      event,
      event.context.sessionName,
      event.context.sessionToken!,
      body.rememberMe,
    );
  }
  if (admin) await writeAudit(u.id, null, "Staff signed in");
  return {
    user: await safeUser(u),
  };
}
