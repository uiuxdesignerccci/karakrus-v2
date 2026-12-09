import { endUserSessions } from "../../../../utils/sessions";
import { getRouterParam } from "h3";
import { run } from "../../../../utils/db";
import { defineApiHandler, readJson } from "../../../../utils/api";
import {
  management,
  manageableStaff,
  delegatableRole,
  validateRoomAssignments,
  auditStaff,
} from "../../../../utils/rbac";
import { staffProfile, uniqueStaffEmail } from "../../../../utils/staff";
import { hash } from "../../../../utils/security";
import { fail } from "../../../../utils/errors";
import { staffPasswordError } from "../../../../../shared/utils/staffPassword";
import { broadcast } from "../../../../utils/events";
const actions = {
  profile: "staff.update",
  status: "staff.set_status",
  password: "staff.reset_password",
  role: "staff.assign_role",
  rooms: "staff.assign_rooms",
} as const;
export default defineApiHandler(async (event) => {
  const action = getRouterParam(event, "action") as keyof typeof actions;
  const id = Number(getRouterParam(event, "id"));
  if (!Object.hasOwn(actions, action) || !Number.isSafeInteger(id))
    fail("Staff action not found.", 404);
  const body = await readJson<{
    firstName: string;
    lastName: string;
    email: string;
    active: boolean;
    password: string;
    roleId: number;
    roomIds: number[];
  }>(event);
  await management(event, actions[action], async (actor) => {
    const target = await manageableStaff(
      actor,
      id,
      action === "profile" || action === "rooms",
      action === "rooms",
    );
    let detail = "";
    if (action === "profile") {
      const profile = staffProfile(body);
      await uniqueStaffEmail(profile.email, id);
      await run(
        "UPDATE users SET first_name=?,last_name=?,email=? WHERE id=?",
        profile.firstName,
        profile.lastName,
        profile.email,
        id,
      );
    } else if (action === "status") {
      if (typeof body.active !== "boolean") fail("Choose active or inactive.");
      await run(
        "UPDATE users SET active=? WHERE id=?",
        body.active ? 1 : 0,
        id,
      );
      detail = body.active ? "active" : "inactive";
    } else if (action === "password") {
      if (typeof body.password !== "string") fail("Enter a password.");
      const error = staffPasswordError({
        firstName: target.first_name,
        lastName: target.last_name,
        password: body.password,
      });
      if (error) fail(error);
      await run(
        "UPDATE users SET password=? WHERE id=?",
        hash(body.password),
        id,
      );
    } else if (action === "role") {
      const role = await delegatableRole(actor, body.roleId);
      await run("UPDATE users SET staff_role_id=? WHERE id=?", role.id, id);
      detail = `role #${role.id}`;
    } else {
      const ids = await validateRoomAssignments(actor, body.roomIds);
      if (actor.isSuperAdmin)
        await run("DELETE FROM staff_rooms WHERE user_id=?", id);
      else
        await run(
          "DELETE FROM staff_rooms WHERE user_id=? AND room_id IN (SELECT room_id FROM staff_rooms WHERE user_id=?)",
          id,
          actor.id,
        );
      for (const room of ids)
        await run(
          "INSERT INTO staff_rooms(user_id,room_id) VALUES(?,?) ON CONFLICT(user_id,room_id) DO NOTHING",
          id,
          room,
        );
      detail = `rooms ${ids.join(",") || "none"}`;
    }
    if (action === "password" || (action === "status" && !body.active))
      await endUserSessions(
        id,
        action === "password" ? "password_reset" : "deactivated",
      );
    await auditStaff(
      actor.id,
      `Staff #${id}: ${action}${detail ? "; " + detail : ""}`,
    );
  });
  broadcast();
  return { ok: true };
}, "admin");
