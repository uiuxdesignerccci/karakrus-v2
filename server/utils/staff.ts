import { all, get, run } from "./db";
import { fail } from "./errors";
import {
  ALL_PERMISSIONS,
  type Permission,
} from "../../shared/utils/permissions";

export function staffProfile(body: {
  firstName?: unknown;
  lastName?: unknown;
  email?: unknown;
}) {
  const { firstName, lastName, email } = body;
  if (
    [firstName, lastName, email].some(
      (value) =>
        typeof value !== "string" || !value.trim() || value.length > 200,
    )
  )
    fail(
      "First name, last name, and email are required (up to 200 characters).",
    );
  const profile = {
    firstName: (firstName as string).trim(),
    lastName: (lastName as string).trim(),
    email: (email as string).trim().toLowerCase(),
  };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email))
    fail("Enter a valid email address.");
  return profile;
}

export async function uniqueStaffEmail(email: string, exceptId = -1) {
  if (
    await get(
      "SELECT id FROM users WHERE lower(email)=lower(?) AND id<>?",
      email,
      exceptId,
    )
  )
    fail("That email address is already registered.", 409);
}

export function roleInput(body: { name?: unknown; permissions?: unknown }) {
  if (
    typeof body.name !== "string" ||
    !body.name.trim() ||
    body.name.trim().length > 60
  )
    fail("Enter a role name up to 60 characters.");
  if (body.name.trim().toLowerCase() === "super admin")
    fail("Super Admin is a protected role.");
  if (
    !Array.isArray(body.permissions) ||
    body.permissions.some((permission) => !ALL_PERMISSIONS.includes(permission))
  )
    fail("Choose valid permissions.");
  return {
    name: body.name.trim(),
    permissions: [...new Set(body.permissions)] as Permission[],
  };
}

export async function roles() {
  const rows = await all<{ id: number; name: string }>(
    "SELECT id,name FROM staff_roles ORDER BY name",
  );
  const permissions = await all<{ role_id: number; permission: Permission }>(
    "SELECT role_id,permission FROM role_permissions",
  );
  return rows.map((role) => ({
    ...role,
    permissions: permissions
      .filter((row) => row.role_id === role.id)
      .map((row) => row.permission),
  }));
}

export async function savePermissions(id: number, permissions: Permission[]) {
  await run("DELETE FROM role_permissions WHERE role_id=?", id);
  for (const permission of permissions)
    await run(
      "INSERT INTO role_permissions(role_id,permission) VALUES(?,?)",
      id,
      permission,
    );
}
