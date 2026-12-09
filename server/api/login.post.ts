import type { UserRecord } from "../types/records";
import { setResponseStatus } from "h3";
import { get, getForUpdate, transaction } from "../utils/db";
import { throttle } from "../utils/auth";
import { completeLogin, loginLocation } from "../utils/login";
import { broadcast } from "../utils/events";
import { matches } from "../utils/security";
import { fail } from "../utils/errors";
import { defineApiHandler, readJson } from "../utils/api";
import { loginWithTemporaryPassword } from "../utils/passwordRecovery";
export default defineApiHandler(async (event) => {
  const body = await readJson<{
    email: string;
    password: string;
    replaceSessionId?: string;
    rememberMe?: boolean;
  }>(event);
  if (body.rememberMe !== undefined && typeof body.rememberMe !== "boolean")
    fail("Save login info must be a boolean.");
  const admin = event.context.sessionName === "kk_admin_session";
  const identifier =
    typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const credentialError = "Incorrect email or password.";
  if (
    admin &&
    typeof identifier === "string" &&
    identifier.length <= 200 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier.trim())
  )
    event.context.auditTarget = identifier.trim().toLowerCase();
  throttle(event, "login");
  const candidate =
    typeof identifier === "string" && identifier.length <= 200
      ? await get<UserRecord>(
          "SELECT * FROM users WHERE lower(email)=lower(?)",
          identifier.trim(),
        )
      : undefined;
  const location =
    candidate?.active &&
    candidate.verified &&
    (candidate.role === "admin") === admin &&
    typeof body.password === "string" &&
    body.password.length <= 200 &&
    matches(body.password, candidate.password)
      ? await loginLocation(event, candidate.id, body.replaceSessionId)
      : null;
  const outcome = await transaction(async () => {
    const u =
      typeof identifier === "string" && identifier.length <= 200
        ? await getForUpdate<UserRecord>(
            "SELECT * FROM users WHERE lower(email)=lower(?)",
            identifier.trim(),
          )
        : undefined;
    if (!u || typeof body.password !== "string" || body.password.length > 200)
      fail(credentialError, 401);
    if (
      !admin &&
      u.role === "player" &&
      u.active &&
      u.verified &&
      (await loginWithTemporaryPassword(event, u, body.password))
    )
      return { needsPasswordChange: true as const };
    if (!matches(body.password, u.password)) fail(credentialError, 401);
    if (!u.active)
      fail(
        !admin && u.role === "player"
          ? "Your account is blocked."
          : credentialError,
        401,
      );
    if (
      (event.context.sessionName === "kk_admin_session") !==
      (u.role === "admin")
    )
      fail(
        u.role === "admin"
          ? "Use the admin console to sign in with this account."
          : "This account does not have admin access.",
        403,
      );
    if (admin) event.context.auditActor = u.id;
    if (!u.verified) {
      if (admin) fail("This staff account is not verified.", 403);
      setResponseStatus(event, 403);
      return {
        error: "Verify your email to continue.",
        needsVerification: true,
      };
    }
    return completeLogin(event, u, body, location);
  });
  if ("user" in outcome || "needsPasswordChange" in outcome) broadcast();
  return outcome;
});
