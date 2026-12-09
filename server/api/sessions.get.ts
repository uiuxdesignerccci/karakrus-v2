import { defineApiHandler } from "../utils/api";
import { listSessions } from "../utils/sessions";
export default defineApiHandler(
  (event) => listSessions(event, event.context.user!.id),
  "user",
);
