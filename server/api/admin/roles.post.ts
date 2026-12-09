import { setResponseStatus } from "h3";
import { get } from "../../utils/db";
import { defineApiHandler, readJson } from "../../utils/api";
import { management, auditStaff } from "../../utils/rbac";
import { roleInput, savePermissions } from "../../utils/staff";
import { can } from "../../../shared/utils/permissions";
import { fail } from "../../utils/errors";
import { broadcast } from "../../utils/events";
export default defineApiHandler(async (event) => {
  const body = roleInput(await readJson(event));
  const id = await management(event, "roles.create", async (actor) => {
    if (body.permissions.some((permission) => !can(actor, permission)))
      fail("You cannot grant permissions you do not hold.", 403);
    if (
      await get(
        "SELECT id FROM staff_roles WHERE lower(name)=lower(?)",
        body.name,
      )
    )
      fail("That role name is already in use.", 409);
    const role = (await get<{ id: number }>(
      "INSERT INTO staff_roles(name) VALUES(?) RETURNING id",
      body.name,
    ))!;
    await savePermissions(role.id, body.permissions);
    await auditStaff(
      actor.id,
      `Created role #${role.id} (${body.name}); permissions ${body.permissions.join(",")}`,
    );
    return role.id;
  });
  broadcast();
  setResponseStatus(event, 201);
  return { id };
}, "roles.create");
