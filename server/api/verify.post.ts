import { defineApiHandler, readJson } from "../utils/api";
import { throttle } from "../utils/auth";
import { verifyEmailCode } from "../utils/otp";
export default defineApiHandler(async (event) => {
  const body = await readJson<{ email: string; code: string }>(event);
  throttle(event, "verify", 10);
  return verifyEmailCode(event, "verify", body);
});
