import { can, type Permission } from "#shared/utils/permissions";
export function usePermissions() {
  const { user } = useAccount("admin");
  return {
    user,
    allowed: (permission: Permission) => can(user.value, permission),
  };
}
