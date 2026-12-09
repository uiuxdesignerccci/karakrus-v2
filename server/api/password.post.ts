import { getSessionLocation } from "../utils/sessionLocation";
import { endUserSessions } from "../utils/sessions";
import { staffPasswordError } from "../../shared/utils/staffPassword";
import { registrationPasswordError } from "../../shared/utils/registration";
import { hash } from "../utils/security";
import type { UserRecord } from "../types/records";
import { auditStaff } from "../utils/rbac";
import { broadcast } from "../utils/events";
import { getForUpdate, run, transaction } from "../utils/db";
import { throttle, session } from "../utils/auth";
import { matches } from "../utils/security";
import { fail } from "../utils/errors";
import { defineApiHandler, readJson } from "../utils/api";
export default defineApiHandler(async (event) => {
  const body = await readJson<{
    password: string;
    code: string;
    currentPassword: string;
  }>(event);
  throttle(event, "password", 5);
  const { currentPassword, password } = body;
  if (
    typeof password !== "string" ||
    password.length < 10 ||
    password.length > 200
  )
    fail("Use a password with 10–200 characters.");
  const location =
    typeof currentPassword === "string" &&
    currentPassword.length <= 200 &&
    matches(currentPassword, event.context.user!.password)
      ? await getSessionLocation(event)
      : null;
  await transaction(async () => {
    const user = await getForUpdate<UserRecord>(
      "SELECT * FROM users WHERE id=? AND active=1",
      event.context.user!.id,
    );
    if (!user) fail("Please sign in to continue.", 401);
    if (
      typeof currentPassword !== "string" ||
      currentPassword.length > 200 ||
      !matches(currentPassword, user.password)
    )
      fail("Current password is incorrect.");

    if (user.role === "admin") {
      const error = staffPasswordError({
        firstName: user.first_name,
        lastName: user.last_name,
        password,
      });
      if (error) fail(error);
    } else {
      const error = registrationPasswordError({
        password,
        firstName: user.first_name,
        lastName: user.last_name,
        birthdate: user.birthdate,
      });
      if (error) fail(error);
    }
    await run(
      "UPDATE users SET password=? WHERE id=?",
      hash(password),
      event.context.user!.id,
    );
    await endUserSessions(user.id, "password_changed");
    await run("DELETE FROM password_recoveries WHERE user_id=?", user.id);
    await session(event, user.id, location);
    if (user.role === "admin")
      await auditStaff(user.id, "Changed own password");
  });
  broadcast();
  return {
    ok: true,
  };
}, "user");
