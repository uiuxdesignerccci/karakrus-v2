import { defineApiHandler } from "../../../utils/api";
import { roles } from "../../../utils/staff";
import { requirePermission } from "../../../utils/rbac";
import { can } from "../../../../shared/utils/permissions";
export default defineApiHandler(async (event) => {
  if (!can(event.context.user, "staff.create"))
    requirePermission(event, "staff.assign_role");
  return {
    roles: (await roles()).filter((role) =>
      role.permissions.every((permission) =>
        can(event.context.user, permission),
      ),
    ),
  };
}, "admin");
