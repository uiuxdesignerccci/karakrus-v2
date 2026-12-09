import { defineApiHandler, readJson } from "../../utils/api";
import { throttle } from "../../utils/auth";
import type { LoginOptions } from "../../utils/login";
import { verifyEmailCode } from "../../utils/otp";
export default defineApiHandler(async (event) => {
  const body = await readJson<LoginOptions & { email: string; code: string }>(
    event,
  );
  throttle(event, "login-otp-verify", 10);
  return verifyEmailCode(event, "login", body);
});
