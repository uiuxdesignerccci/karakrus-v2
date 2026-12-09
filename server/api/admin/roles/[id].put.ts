import { getRouterParam } from "h3";
import { get, run } from "../../../utils/db";
import { defineApiHandler, readJson } from "../../../utils/api";
import { management, delegatableRole, auditStaff } from "../../../utils/rbac";
import { roleInput, savePermissions } from "../../../utils/staff";
import { can } from "../../../../shared/utils/permissions";
import { fail } from "../../../utils/errors";
import { broadcast } from "../../../utils/events";
export default defineApiHandler(async (event) => {
  const id = Number(getRouterParam(event, "id"));
  const body = roleInput(await readJson(event));
  await management(event, "roles.update", async (actor) => {
    await delegatableRole(actor, id);
    if (actor.staff_role_id === id) fail("You cannot edit your own role.", 403);
    if (body.permissions.some((permission) => !can(actor, permission)))
      fail("You cannot grant permissions you do not hold.", 403);
    if (
      await get(
        "SELECT id FROM staff_roles WHERE lower(name)=lower(?) AND id<>?",
        body.name,
        id,
      )
    )
      fail("That role name is already in use.", 409);
    await run("UPDATE staff_roles SET name=? WHERE id=?", body.name, id);
    await savePermissions(id, body.permissions);
    await auditStaff(
      actor.id,
      `Updated role #${id} (${body.name}); permissions ${body.permissions.join(",")}`,
    );
  });
  broadcast();
  return { ok: true };
}, "roles.update");
