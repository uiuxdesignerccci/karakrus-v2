import { endUserSessions } from "../utils/sessions";
import { deleteCookie } from "h3";
import { getForUpdate, transaction } from "../utils/db";
import { digest } from "../utils/security";
import { writeAudit } from "../utils/audit";
import { broadcast } from "../utils/events";
import { defineApiHandler } from "../utils/api";
export default defineApiHandler(async (event) => {
  await transaction(async () => {
    if (event.context.user)
      await getForUpdate(
        "SELECT id FROM users WHERE id=?",
        event.context.user.id,
      );
    if (event.context.user && event.context.sessionToken)
      await endUserSessions(
        event.context.user.id,
        "logout",
        digest(event.context.sessionToken),
      );
    if (event.context.user?.role === "admin")
      await writeAudit(event.context.user.id, null, "Staff signed out");
  });
  deleteCookie(event, event.context.sessionName, { path: "/" });
  broadcast();
  return { ok: true };
});
