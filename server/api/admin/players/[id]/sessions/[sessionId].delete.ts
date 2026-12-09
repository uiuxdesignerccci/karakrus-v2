import { getRouterParam } from "h3";
import { defineApiHandler } from "../../../../../utils/api";
import { playerTarget } from "../../../../../utils/players";
import { revokeSession } from "../../../../../utils/sessions";
export default defineApiHandler(
  async (event) =>
    revokeSession(
      event,
      await playerTarget(event),
      getRouterParam(event, "sessionId") || "",
    ),
  "players.end_sessions",
);
