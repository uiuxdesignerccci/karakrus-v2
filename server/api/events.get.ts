import { getQuery, setHeader } from "h3";
import { defineApiHandler } from "../utils/api";
import { get } from "../utils/db";
import type { RoomRecord } from "../types/records";
import { requireRoomAccess } from "../utils/access";
import { fail } from "../utils/errors";
import { requirePermission } from "../utils/rbac";
import { subscribe } from "../utils/events";
export default defineApiHandler(async (event) => {
  if (event.context.sessionName === "kk_admin_session" && !event.context.user)
    fail("Please sign in to continue.", 401);
  setHeader(event, "X-Accel-Buffering", "no");
  const requested = getQuery(event).room;
  let roomId: number | undefined;
  if (requested !== undefined) {
    if (!event.context.user) fail("Please sign in to continue.", 401);
    roomId = Number(requested);
    if (!Number.isSafeInteger(roomId)) fail("Invalid room.");
    const room = await get<RoomRecord>(
      "SELECT * FROM rooms WHERE id=?",
      roomId,
    );
    if (!room) fail("Room not found.", 404);
    await requireRoomAccess(room, event.context.user);
    if (event.context.user?.role === "admin")
      requirePermission(event, "chat.view");
  }
  return subscribe(event, roomId);
});
