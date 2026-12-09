import { safeUser } from "../utils/user";
import { defineApiHandler } from "../utils/api";
export default defineApiHandler(async (event) => {
  return {
    user: event.context.user! ? await safeUser(event.context.user!) : null,
  };
});
