import { defineApiHandler } from "../../utils/api";
import { sessionHistory } from "../../utils/sessions";
export default defineApiHandler(
  (event) => sessionHistory(event, event.context.user!.id),
  "user",
);
