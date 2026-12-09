import { getRouterParam } from "h3";
import { defineApiHandler } from "../../utils/api";
import { revokeSession } from "../../utils/sessions";
export default defineApiHandler(
  (event) =>
    revokeSession(
      event,
      event.context.user!.id,
      getRouterParam(event, "id") || "",
    ),
  "user",
);
