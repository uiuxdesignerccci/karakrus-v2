import { getRouterParam } from "h3";
import { defineApiHandler } from "../../../../../utils/api";
import { revokeSession } from "../../../../../utils/sessions";
import { staffSessionTarget } from "../../../../../utils/staffSessions";
export default defineApiHandler(
  async (event) =>
    revokeSession(
      event,
      await staffSessionTarget(event),
      getRouterParam(event, "sessionId") || "",
    ),
  "admin",
);
