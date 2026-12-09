import { defineApiHandler } from "../../utils/api";
import { PERMISSIONS } from "../../../shared/utils/permissions";
export default defineApiHandler(
  () => ({ permissions: PERMISSIONS }),
  "roles.view",
);
