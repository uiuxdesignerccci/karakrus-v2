import { setHeader } from "h3";
import { generateRegistrationPassword } from "../../../shared/utils/registration";
import type { UserRecord } from "../../types/records";
import { defineApiHandler } from "../../utils/api";
import { throttle } from "../../utils/auth";
import { get } from "../../utils/db";
import { fail } from "../../utils/errors";
import {
  passwordRecovery,
  recoveryUnavailable,
} from "../../utils/passwordRecovery";

export default defineApiHandler(async (event) => {
  setHeader(event, "Cache-Control", "private, no-store");
  throttle(event, "generate-reset-password", 10);
  const recovery = await passwordRecovery(event);
  const user = await get<UserRecord>(
    "SELECT * FROM users WHERE id=? AND role='player' AND active=1 AND verified=1",
    recovery.user_id,
  );
  if (!user) fail(recoveryUnavailable, 401);
  return {
    password: generateRegistrationPassword({
      firstName: user.first_name,
      lastName: user.last_name,
      birthdate: user.birthdate,
    }),
  };
});
