import type { UserRecord } from "../types/records";
import { loadStaffAccess } from "./rbac";
export const safeUser = async (u: UserRecord) => {
  await loadStaffAccess(u);
  return {
    id: u.id,
    firstName: u.first_name,
    lastName: u.last_name,
    email: u.email,
    role: u.role,
    balance: u.balance,
    ...(u.role === "admin"
      ? {
          active: u.active === 1,
          isSuperAdmin: u.isSuperAdmin,
          staffRole: u.staffRole,
          permissions: u.permissions,
          roomIds: u.roomIds,
        }
      : {}),
  };
};
