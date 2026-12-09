import { defineApiHandler } from "../../utils/api";
import { roles } from "../../utils/staff";
export default defineApiHandler(async () => {
  return { roles: await roles() };
}, "roles.view");
