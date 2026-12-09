import { get } from "../utils/db";
import { production } from "../utils/security";
import { defineApiHandler } from "../utils/api";
import { emailConfigured } from "../utils/email";
export default defineApiHandler(async (event) => {
  return {
    demo: !production,
    emailConfigured,
    announcement:
      (await get<{
        value: string;
      }>("SELECT value FROM settings WHERE key=?", "announcement"))!?.value ||
      "",
  };
});
