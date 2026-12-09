import { get } from "../../utils/db";
import { defineApiHandler } from "../../utils/api";
import { newPlayerStartingBalance } from "../../utils/settings";
import { emailConfigured } from "../../utils/email";
export default defineApiHandler(async (event) => {
  return {
    announcement:
      (await get<{
        value: string;
      }>("SELECT value FROM settings WHERE key=?", "announcement"))!?.value ||
      "",
    emailConfigured,
    startingBalance: await newPlayerStartingBalance(),
  };
}, "settings.view");
