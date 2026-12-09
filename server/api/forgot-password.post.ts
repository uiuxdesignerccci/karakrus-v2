import { defineApiHandler, readJson } from "../utils/api";
import { throttle } from "../utils/auth";
import { fail } from "../utils/errors";
import { sendTemporaryPassword } from "../utils/passwordRecovery";

export default defineApiHandler(async (event) => {
  throttle(event, "forgot-password", 5);
  const { email } = await readJson<{ email: string }>(event);
  if (
    typeof email !== "string" ||
    email.length > 200 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
  )
    fail("Enter a valid email address.");
  await sendTemporaryPassword(email.trim().toLowerCase());
  return { ok: true };
});
