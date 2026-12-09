import type { H3Event } from "h3";
import { getRouterParam } from "h3";
import type { RoomRecord, UserRecord } from "../types/records";
import type { Invitation } from "../../shared/types/game";
import { get, getForUpdate } from "./db";
import { fail } from "./errors";
import { writeAudit } from "./audit";
import { requireStaffRoom } from "./rbac";
export function getRoomId(event: H3Event) {
  const id = Number(getRouterParam(event, "id"));
  if (!Number.isSafeInteger(id)) fail("Room not found.", 404);
  return id;
}
export async function findRoom(event: H3Event, lock = false) {
  const room = await (lock ? getForUpdate<RoomRecord> : get<RoomRecord>)(
    "SELECT * FROM rooms WHERE id=?",
    getRoomId(event),
  );
  if (!room) fail("Room not found.", 404);
  if (event.context.user?.role === "admin")
    requireStaffRoom(event.context.user, room.id);
  return room;
}
export async function roomAccess(
  room: RoomRecord,
  user?: UserRecord,
): Promise<"accepted" | "revoking" | undefined> {
  if (user?.role === "admin") {
    requireStaffRoom(user, room.id);
    return "accepted";
  }
  if (room.visibility === "public") return "accepted";
  if (!user) return;
  const invitation = await get<Invitation>(
    "SELECT * FROM room_invitations WHERE room_id=? AND user_id=?",
    room.id,
    user.id,
  );
  if (invitation?.status === "accepted") return "accepted";
  if (
    invitation?.status === "revoking" &&
    invitation.revoke_round === room.round_number &&
    (await get(
      "SELECT id FROM bets WHERE room_id=? AND user_id=? AND round_number=? AND settled=0",
      room.id,
      user.id,
      room.round_number,
    ))
  )
    return "revoking";
}
export async function requireRoomAccess(
  room: RoomRecord,
  user?: UserRecord,
  betting = false,
) {
  const access = await roomAccess(room, user);
  if (!access || (betting && access === "revoking"))
    fail(
      betting && access === "revoking"
        ? "Access is ending after this round. Additional bets are disabled."
        : "An accepted invitation is required for this VIP room.",
      403,
    );
  return access;
}
export async function auditRoom(
  adminId: number,
  roomId: number,
  action: string,
) {
  await writeAudit(adminId, roomId, action);
}
