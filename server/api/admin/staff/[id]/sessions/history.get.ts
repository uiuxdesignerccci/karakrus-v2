import { defineApiHandler } from "../../../../../utils/api";
import { sessionHistory } from "../../../../../utils/sessions";
import { staffSessionTarget } from "../../../../../utils/staffSessions";
export default defineApiHandler(
  async (event) => sessionHistory(event, await staffSessionTarget(event)),
  "admin",
);
