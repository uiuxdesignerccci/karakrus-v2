import { defineApiHandler } from "../../../../utils/api";
import { getRoomId } from "../../../../utils/access";
import { get } from "../../../../utils/db";
import { requireStaffRoom } from "../../../../utils/rbac";
import { roomDetection } from "../../../../utils/detection";
import { fail } from "../../../../utils/errors";
import type { RoomRecord } from "../../../../types/records";
export default defineApiHandler(async (event) => {
  const room = await get<RoomRecord>(
    "SELECT * FROM rooms WHERE id=?",
    getRoomId(event),
  );
  if (!room) fail("Room not found.", 404);
  requireStaffRoom(event.context.user!, room.id);
  if (room.game_mode === "algorithm")
    fail("Virtual rooms do not use streams or coin detection.");
  return roomDetection(room);
}, "rooms.view");
