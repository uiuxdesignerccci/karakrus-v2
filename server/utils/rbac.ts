import type { H3Event } from "h3";
import type { UserRecord } from "../types/records";
import {
  ALL_PERMISSIONS,
  can,
  type Permission,
} from "../../shared/utils/permissions";
import { all, get, run, transaction, db } from "./db";
import { fail } from "./errors";
import { writeAudit } from "./audit";

export async function loadStaffAccess(user: UserRecord) {
  if (user.role !== "admin") return user;
  user.isSuperAdmin = user.is_super_admin === 1;
  user.staffRole = user.staff_role_id
    ? ((await get<{ id: number; name: string }>(
        "SELECT id,name FROM staff_roles WHERE id=?",
        user.staff_role_id,
      )) ?? null)
    : null;
  user.permissions = user.isSuperAdmin
    ? [...ALL_PERMISSIONS]
    : (
        await all<{ permission: Permission }>(
          "SELECT permission FROM role_permissions WHERE role_id=?",
          user.staff_role_id,
        )
      ).map((row) => row.permission);
  user.roomIds = (
    await all<{ room_id: number }>(
      "SELECT room_id FROM staff_rooms WHERE user_id=?",
      user.id,
    )
  ).map((row) => row.room_id);
  return user;
}

export function requirePermission(event: H3Event, permission: Permission) {
  const user = event.context.user;
  if (!user) fail("Please sign in to continue.", 401);
  if (!can(user, permission))
    fail("You do not have permission to perform this action.", 403);
  return user;
}

export function assignedRoom(user: UserRecord, roomId: number) {
  return user.isSuperAdmin || !!user.roomIds?.includes(roomId);
}

export function requireStaffRoom(user: UserRecord, roomId: number) {
  if (!can(user, "rooms.view") || !assignedRoom(user, roomId))
    fail("You do not have access to this room.", 403);
}

export async function auditStaff(actor: number, action: string) {
  await writeAudit(actor, null, action);
}

// Serialize management changes so concurrent requests cannot bypass delegation limits.
export async function management<T>(
  event: H3Event,
  permission: Permission,
  handler: (actor: UserRecord) => Promise<T>,
) {
  return transaction(async () => {
    if (db.postgres) await run("SELECT pg_advisory_xact_lock(746321, 2)");
    const actor = await get<UserRecord>(
      "SELECT * FROM users WHERE id=? AND active=1",
      event.context.user!.id,
    );
    if (!actor) fail("Please sign in to continue.", 401);
    event.context.user = await loadStaffAccess(actor);
    requirePermission(event, permission);
    return handler(actor);
  });
}

export async function manageableStaff(
  actor: UserRecord,
  id: number,
  allowSelf = false,
  assignmentOnly = false,
) {
  const target = await get<UserRecord>(
    "SELECT * FROM users WHERE id=? AND role='admin'",
    id,
  );
  if (!target) fail("Staff account not found.", 404);
  if (target.is_super_admin || (!allowSelf && target.id === actor.id))
    fail("This account is protected from this change.", 403);
  await loadStaffAccess(target);
  if (
    !actor.isSuperAdmin &&
    target.permissions!.some((permission) => !can(actor, permission))
  )
    fail("You cannot manage an account with permissions you do not hold.", 403);
  if (
    !actor.isSuperAdmin &&
    !assignmentOnly &&
    target.roomIds!.some((room) => !assignedRoom(actor, room))
  )
    fail("You cannot manage an account assigned outside your rooms.", 403);
  return target;
}

export async function delegatableRole(actor: UserRecord, roleId: unknown) {
  if (!Number.isSafeInteger(roleId)) fail("Choose a valid role.");
  const role = await get<{ id: number; name: string }>(
    "SELECT id,name FROM staff_roles WHERE id=?",
    roleId as number,
  );
  if (!role) fail("Role not found.", 404);
  const permissions = await all<{ permission: Permission }>(
    "SELECT permission FROM role_permissions WHERE role_id=?",
    role.id,
  );
  if (permissions.some((row) => !can(actor, row.permission)))
    fail("You cannot grant permissions you do not hold.", 403);
  return role;
}

export async function validateRoomAssignments(
  actor: UserRecord,
  value: unknown,
) {
  if (
    !Array.isArray(value) ||
    value.length > 1000 ||
    value.some((id) => !Number.isSafeInteger(id))
  )
    fail("Choose valid rooms.");
  const ids = [...new Set(value)] as number[];
  for (const id of ids) {
    if (!actor.isSuperAdmin && !assignedRoom(actor, id))
      fail("You can assign only your own rooms.", 403);
    if (!(await get("SELECT id FROM rooms WHERE id=?", id)))
      fail("Room not found.", 404);
  }
  return ids;
}
