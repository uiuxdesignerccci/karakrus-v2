import type { H3Event } from "h3";
import type { Audit } from "../../shared/types/game";
import { get, run } from "./db";

export async function writeAudit(
  actor: number | null,
  room: number | null,
  action: string,
  options: {
    outcome?: Audit["outcome"];
    actorKind?: Audit["actor_kind"];
    target?: string;
    status?: number;
    reason?: string;
  } = {},
) {
  const user =
    actor === null
      ? undefined
      : await get<{ name: string }>(
          "SELECT first_name || ' ' || last_name name FROM users WHERE id=?",
          actor,
        );
  const kind = options.actorKind ?? (actor === null ? "system" : "staff");
  const name =
    user?.name ??
    {
      detector: "AI detector",
      system: "System",
      unauthenticated: "Unauthenticated attempt",
      unknown: "Unknown actor",
      staff: "Former staff",
    }[kind];
  await run(
    "INSERT INTO audit(admin_id,room_id,action,created,outcome,actor_name,actor_kind,target,status,reason) VALUES(?,?,?,?,?,?,?,?,?,?)",
    actor,
    room,
    action.slice(0, 2000),
    Date.now(),
    options.outcome ?? "success",
    name,
    kind,
    options.target?.slice(0, 200) ?? null,
    options.status ?? null,
    options.reason?.slice(0, 500) ?? null,
  );
}

const operations: Record<string, string> = {
  "/api/admin/rooms": "Room creation",
  "/api/admin/rooms/:id": "Room settings change",
  "/api/admin/rooms/:id/action": "Round action",
  "/api/admin/rooms/:id/stream": "Player stream change",
  "/api/admin/rooms/:id/staff-stream": "Staff stream change",
  "/api/admin/rooms/:id/detection": "Coin detection change",
  "/api/admin/rooms/:id/moderation": "Chat moderation",
  "/api/admin/rooms/:id/invitations": "VIP invitation change",
  "/api/admin/staff": "Staff account creation",
  "/api/admin/staff/:id/profile": "Staff profile change",
  "/api/admin/staff/:id/status": "Staff status change",
  "/api/admin/staff/:id/password": "Staff password reset",
  "/api/admin/staff/:id/role": "Staff role change",
  "/api/admin/staff/:id/rooms": "Staff room assignment",
  "/api/admin/roles": "Role creation",
  "/api/admin/roles/:id": "Role change",
  "/api/admin/settings": "Portal settings change",
  "/api/admin/players/:id/coins": "Player coin grant",
  "/api/admin/players/:id/status": "Player status change",
  "/api/password": "Password change",
  "/api/logout": "Staff sign-out",
};

export async function auditFailure(
  event: H3Event,
  status: number,
  reason: string,
) {
  const path = event.path.split("?")[0]!;
  const exporting =
    event.method === "GET" && path === "/api/admin/audit/export";
  if (["GET", "HEAD", "OPTIONS"].includes(event.method) && !exporting) return;
  const staffAuth =
    event.context.sessionName === "kk_admin_session" && path === "/api/login";
  const adminRoute = path.startsWith("/api/admin/");
  const staffActor =
    event.context.user?.role === "admin" ? event.context.user.id : null;
  if (
    !staffAuth &&
    !adminRoute &&
    (staffActor === null ||
      (!operations[path] && !path.startsWith("/api/sessions/")))
  )
    return;
  const room = /^\/api\/admin\/rooms\/([1-9]\d*)(?:\/|$)/.exec(path);
  const roomId =
    room && Number.isSafeInteger(Number(room[1])) ? Number(room[1]) : null;
  const staff = /^\/api\/admin\/staff\/([1-9]\d*)(?:\/|$)/.exec(path);
  const role = /^\/api\/admin\/roles\/([1-9]\d*)(?:\/|$)/.exec(path);
  const player = /^\/api\/admin\/players\/([1-9]\d*)(?:\/|$)/.exec(path);
  const operation = exporting
    ? "Audit trail export"
    : staffAuth
      ? "Staff sign-in"
      : (event.context.auditOperation ??
        operations[path.replace(/\/[1-9]\d*(?=\/|$)/g, "/:id")] ??
        (path.includes("/sessions/")
          ? "Session revocation"
          : "Administrative change"));
  const actor = staffAuth ? (event.context.auditActor ?? null) : staffActor;
  await writeAudit(actor, roomId, operation, {
    outcome: "failure",
    actorKind: actor === null ? "unauthenticated" : "staff",
    target:
      event.context.auditTarget ??
      (roomId !== null
        ? `Room #${roomId}`
        : staff && Number.isSafeInteger(Number(staff[1]))
          ? `Staff #${staff[1]}`
          : player && Number.isSafeInteger(Number(player[1]))
            ? `Player #${player[1]}`
            : role && Number.isSafeInteger(Number(role[1]))
              ? `Role #${role[1]}`
              : undefined),
    status,
    reason,
  });
}
