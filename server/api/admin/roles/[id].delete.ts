import { getRouterParam } from "h3";
import { get, run } from "../../../utils/db";
import { defineApiHandler } from "../../../utils/api";
import { management, delegatableRole, auditStaff } from "../../../utils/rbac";
import { fail } from "../../../utils/errors";
import { broadcast } from "../../../utils/events";
export default defineApiHandler(async (event) => {
  const id = Number(getRouterParam(event, "id"));
  await management(event, "roles.delete", async (actor) => {
    await delegatableRole(actor, id);
    if (await get("SELECT id FROM users WHERE staff_role_id=?", id))
      fail("Assign staff to another role before deleting this role.", 409);
    await run("DELETE FROM staff_roles WHERE id=?", id);
    await auditStaff(actor.id, `Deleted role #${id}`);
  });
  broadcast();
  return { ok: true };
}, "roles.delete");
