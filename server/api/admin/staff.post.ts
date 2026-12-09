import { randomBytes } from "node:crypto";
import { setResponseStatus } from "h3";
import type { UserRecord } from "../../types/records";
import { get, run } from "../../utils/db";
import { defineApiHandler, readJson } from "../../utils/api";
import {
  management,
  delegatableRole,
  validateRoomAssignments,
  requirePermission,
  auditStaff,
} from "../../utils/rbac";
import { staffProfile, uniqueStaffEmail } from "../../utils/staff";
import { hash } from "../../utils/security";
import { safeUser } from "../../utils/user";
import { fail } from "../../utils/errors";
import { staffPasswordError } from "../../../shared/utils/staffPassword";
import { broadcast } from "../../utils/events";
export default defineApiHandler(async (event) => {
  const body = await readJson<{
    firstName: string;
    lastName: string;
    email: string;
    password: string;
    roleId: number;
    roomIds?: number[];
  }>(event);
  const profile = staffProfile(body);
  if (typeof body.password !== "string") fail("Enter a password.");
  const error = staffPasswordError({ ...profile, password: body.password });
  if (error) fail(error);
  const user = await management(event, "staff.create", async (actor) => {
    await uniqueStaffEmail(profile.email);
    const role = await delegatableRole(actor, body.roleId);
    if (
      body.roomIds !== undefined &&
      (!Array.isArray(body.roomIds) || body.roomIds.length)
    )
      requirePermission(event, "staff.assign_rooms");
    const roomIds = await validateRoomAssignments(actor, body.roomIds ?? []);
    const user = (await get<UserRecord>(
      "INSERT INTO users(username,password,first_name,last_name,birthdate,email,verified,role,balance,staff_role_id) VALUES(?,?,?,?,'',?,1,'admin',0,?) RETURNING *",
      "staff_" + randomBytes(12).toString("hex"),
      hash(body.password),
      profile.firstName,
      profile.lastName,
      profile.email,
      role.id,
    ))!;
    for (const room of roomIds)
      await run(
        "INSERT INTO staff_rooms(user_id,room_id) VALUES(?,?)",
        user.id,
        room,
      );
    await auditStaff(
      actor.id,
      `Created staff #${user.id}; role #${role.id}; rooms ${roomIds.join(",") || "none"}`,
    );
    return safeUser(user);
  });
  broadcast();
  setResponseStatus(event, 201);
  return { user };
}, "staff.create");
