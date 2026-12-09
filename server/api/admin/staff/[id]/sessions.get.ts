import { defineApiHandler } from "../../../../utils/api";
import { listSessions } from "../../../../utils/sessions";
import { staffSessionTarget } from "../../../../utils/staffSessions";
export default defineApiHandler(
  async (event) => listSessions(event, await staffSessionTarget(event)),
  "admin",
);
