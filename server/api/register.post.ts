import { randomUUID } from "node:crypto";
import type { UserRecord } from "../types/records";
import type { RegistrationInput } from "../../shared/types/game";
import {
  registrationBirthdateError,
  registrationPasswordError,
} from "../../shared/utils/registration";
import { setResponseStatus } from "h3";
import { get, getForUpdate, transaction } from "../utils/db";
import { authEmail } from "../utils/otp";
import { throttle, sendOTP } from "../utils/auth";
import { fail } from "../utils/errors";
import { defineApiHandler, readJson } from "../utils/api";
import { newPlayerStartingBalance } from "../utils/settings";
export default defineApiHandler(async (event) => {
  const body = await readJson<RegistrationInput>(event);
  throttle(event, "register", 5);
  const { firstName, lastName, birthdate, password } = body;
  const email = authEmail(body.email);
  if (
    ![firstName, lastName, birthdate, email, password].every(
      (v) => typeof v === "string" && v.length > 0 && v.length <= 200,
    )
  )
    fail("Complete all registration fields.");
  const birthdateError = registrationBirthdateError(birthdate);
  if (birthdateError) fail(birthdateError);
  const passwordError = registrationPasswordError(body);
  if (passwordError) fail(passwordError);
  if (
    (await get<UserRecord>("SELECT id FROM users WHERE lower(email)=?", email))!
  )
    fail("That email is already registered. Sign in or resend verification.");
  const id = await (async () => {
    try {
      return Number(
        (await get<{
          id: number;
        }>(
          "INSERT INTO users(username,password,first_name,last_name,birthdate,email,balance) VALUES(?,?,?,?,?,?,?) RETURNING id",
          randomUUID(),
          hash(password),
          firstName.trim(),
          lastName.trim(),
          birthdate,
          email.toLowerCase(),
          await newPlayerStartingBalance(),
        ))!.id,
      );
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === "23505" || code === "ERR_SQLITE_ERROR") {
        if (await get("SELECT id FROM users WHERE lower(email)=?", email))
          fail(
            "That email is already registered. Sign in or resend verification.",
          );
      }
      throw error;
    }
  })();
  await transaction(async () => {
    await sendOTP(
      (await getForUpdate<UserRecord>("SELECT * FROM users WHERE id=?", id))!,
    );
  });
  {
    setResponseStatus(event, 201);
    return {
      needsVerification: true,
      email,
    };
  }
});
