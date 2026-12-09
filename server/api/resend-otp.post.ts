import { defineApiHandler, readJson } from "../utils/api";
import { throttle } from "../utils/auth";
import { authEmail, requestEmailCode } from "../utils/otp";
export default defineApiHandler(async (event) => {
  const body = await readJson<{ email: string }>(event);
  throttle(event, "resend", 3);
  return requestEmailCode(event, authEmail(body.email), "verify");
});
