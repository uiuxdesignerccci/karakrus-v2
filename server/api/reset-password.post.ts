import { registrationPasswordError } from "../../shared/utils/registration";
import type { UserRecord } from "../types/records";
import { defineApiHandler, readJson } from "../utils/api";
import { session, throttle } from "../utils/auth";
import { getForUpdate, run, transaction } from "../utils/db";
import { fail } from "../utils/errors";
import { broadcast } from "../utils/events";
import {
  clearRecoveryCookie,
  passwordRecovery,
  recoveryUnavailable,
  type PasswordRecoveryRecord,
} from "../utils/passwordRecovery";
import { hash, matches } from "../utils/security";
import { getSessionLocation } from "../utils/sessionLocation";
import { endUserSessions } from "../utils/sessions";
import { safeUser } from "../utils/user";

export default defineApiHandler(async (event) => {
  throttle(event, "reset-password", 5);
  const { password } = await readJson<{ password: string }>(event);
  if (typeof password !== "string" || password.length > 200)
    fail("Enter a new password with at most 200 characters.");
  const candidate = await passwordRecovery(event);
  const location = await getSessionLocation(event);
  const user = await transaction(async () => {
    const user = await getForUpdate<UserRecord>(
      "SELECT * FROM users WHERE id=? AND role='player' AND active=1 AND verified=1",
      candidate.user_id,
    );
    const recovery = await getForUpdate<PasswordRecoveryRecord>(
      "SELECT * FROM password_recoveries WHERE user_id=?",
      candidate.user_id,
    );
    if (
      !user ||
      !recovery ||
      recovery.reset_token !== candidate.reset_token ||
      recovery.expires <= Date.now()
    )
      fail(recoveryUnavailable, 401);
    const error = registrationPasswordError({
      password,
      firstName: user.first_name,
      lastName: user.last_name,
      birthdate: user.birthdate,
    });
    if (error) fail(error);
    if (matches(password, recovery.password))
      fail("Choose a different password from your temporary password.");
    await run(
      "UPDATE users SET password=? WHERE id=?",
      hash(password),
      user.id,
    );
    await run("DELETE FROM password_recoveries WHERE user_id=?", user.id);
    await endUserSessions(user.id, "password_reset");
    await session(event, user.id, location);
    return safeUser(user);
  });
  clearRecoveryCookie(event);
  broadcast();
  return { user };
});
