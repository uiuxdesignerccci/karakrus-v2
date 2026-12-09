import { setHeader } from "h3";
import { defineApiHandler } from "../utils/api";
import { passwordRecovery } from "../utils/passwordRecovery";

export default defineApiHandler(async (event) => {
  setHeader(event, "Cache-Control", "private, no-store");
  await passwordRecovery(event);
  return { ok: true };
});
