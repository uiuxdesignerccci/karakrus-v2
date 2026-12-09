export const PERMISSIONS = {
  "dashboard.view": "View dashboard",
  "audit.view": "View activity logs",
  "audit.export": "Export audit trail",
  "rooms.view": "View assigned rooms",
  "rooms.create": "Create rooms",
  "rooms.update": "Edit room settings",
  "rounds.start": "Start betting",
  "rounds.break": "Take a break",
  "rounds.final": "Start final round",
  "rounds.settle": "Confirm result and settle payouts",
  "streams.update": "Edit player stream",
  "staff_streams.view": "Watch staff feed in console",
  "staff_streams.update": "Edit staff stream",
  "players.search": "Search verified players",
  "players.view": "View all players, metrics, sessions, and activities",
  "players.set_status": "Block and unblock players platform-wide",
  "players.end_sessions": "End player sessions",
  "players.give_coins": "Give coins to players",
  "payments.view": "View payment transactions",
  "invitations.view": "View VIP invitations",
  "invitations.create": "Invite players",
  "invitations.revoke": "Revoke room access",
  "chat.view": "Read room chat",
  "chat.send": "Send messages and reactions",
  "chat.delete": "Delete chat messages",
  "chat.mute": "Mute and unmute players",
  "settings.view": "View portal settings",
  "settings.update": "Update announcement and new player starting coins",
  "staff.view": "View staff accounts",
  "staff.create": "Create staff accounts",
  "staff.update": "Edit staff names and email",
  "staff.set_status": "Activate and deactivate staff",
  "staff.reset_password": "Reset staff passwords",
  "staff.assign_role": "Assign staff roles",
  "staff.assign_rooms": "Assign staff rooms",
  "roles.view": "View roles",
  "roles.create": "Create roles",
  "roles.update": "Edit roles and permissions",
  "roles.delete": "Delete unused roles",
} as const;

export type Permission = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];
export const ADMIN_PERMISSIONS = ALL_PERMISSIONS.filter(
  (permission) =>
    permission !== "audit.export" &&
    permission !== "payments.view" &&
    !permission.startsWith("staff.") &&
    !permission.startsWith("roles."),
).concat(["staff.view", "roles.view", "staff.assign_rooms"]);
export const OPERATOR_PERMISSIONS: Permission[] = [
  "rooms.view",
  "rounds.start",
  "rounds.break",
  "rounds.final",
  "rounds.settle",
  "staff_streams.view",
  "chat.view",
  "chat.send",
];

export function can(
  user:
    | { role: string; isSuperAdmin?: boolean; permissions?: Permission[] }
    | null
    | undefined,
  permission: Permission,
) {
  return (
    user?.role === "admin" &&
    (user.isSuperAdmin === true || !!user.permissions?.includes(permission))
  );
}

export function staffHome(user: Parameters<typeof can>[0]) {
  if (can(user, "dashboard.view")) return "/admin";
  if (can(user, "audit.view")) return "/admin/audit";
  if (can(user, "rooms.view")) return "/admin/rooms";
  if (can(user, "players.view")) return "/admin/players";
  if (can(user, "payments.view")) return "/admin/payments";
  if (can(user, "staff.view")) return "/admin/staff";
  if (can(user, "roles.view")) return "/admin/roles";
  return "/admin/settings";
}

export function staffPageAllowed(
  path: string,
  user: (Parameters<typeof can>[0] & { roomIds?: number[] }) | null | undefined,
) {
  if (path === "/admin" || path === "/admin/")
    return can(user, "dashboard.view") || can(user, "audit.view");
  if (path.startsWith("/admin/rooms")) {
    const id = /^\/admin\/rooms\/(\d+)\/?$/.exec(path)?.[1];
    return (
      can(user, "rooms.view") &&
      (!id || user?.isSuperAdmin || !!user?.roomIds?.includes(Number(id)))
    );
  }
  if (path === "/admin/audit") return can(user, "audit.view");
  if (path === "/admin/sessions")
    return user?.role === "admin" && user.isSuperAdmin === true;
  if (path === "/admin/staff") return can(user, "staff.view");
  if (path === "/admin/players") return can(user, "players.view");
  if (path === "/admin/payments") return can(user, "payments.view");
  if (path === "/admin/roles") return can(user, "roles.view");
  if (path === "/admin/guide") return user?.role === "admin";
  return path === "/admin/settings";
}
