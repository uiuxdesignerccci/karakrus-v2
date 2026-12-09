import {
  defineEventHandler,
  getCookie,
  getHeader,
  getQuery,
  setHeaders,
} from "h3";
import type { UserRecord } from "../types/records";
import { get, run } from "../utils/db";
import { digest } from "../utils/security";
import { loadStaffAccess } from "../utils/rbac";
export default defineEventHandler(async (event) => {
  setHeaders(event, {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
  });
  if (!event.path.startsWith("/api/")) return;
  event.context.sessionName =
    getHeader(event, "x-kk-portal") === "admin" ||
    getQuery(event).portal === "admin"
      ? "kk_admin_session"
      : "kk_session";
  const token = getCookie(event, event.context.sessionName);
  event.context.sessionToken = token;
  event.context.user = token
    ? await get<UserRecord>(
        "SELECT u.* FROM sessions s JOIN users u ON s.user_id=u.id WHERE s.token=? AND s.expires>? AND u.active=1",
        digest(token),
        Date.now(),
      )
    : undefined;
  if (event.context.user) {
    if (
      (event.context.sessionName === "kk_admin_session") !==
      (event.context.user.role === "admin")
    ) {
      event.context.user = undefined;
      return;
    }
    const now = Date.now();
    const touched = await run(
      "UPDATE sessions SET last_seen=? WHERE token=? AND (last_seen IS NULL OR last_seen<?)",
      now,
      digest(token!),
      now - 60000,
    );
    if (touched.changes)
      await run(
        "UPDATE session_history SET last_seen=? WHERE session_id IN (SELECT id FROM sessions WHERE token=?) AND ended IS NULL",
        now,
        digest(token!),
      );
    await loadStaffAccess(event.context.user);
  }
});
