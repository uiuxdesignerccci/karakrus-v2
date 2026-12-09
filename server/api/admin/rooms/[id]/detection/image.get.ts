import { getQuery, setHeader } from "h3";
import { defineApiHandler } from "../../../../../utils/api";
import { getRoomId } from "../../../../../utils/access";
import { get } from "../../../../../utils/db";
import { requireStaffRoom } from "../../../../../utils/rbac";
import { fail } from "../../../../../utils/errors";
export default defineApiHandler(async (event) => {
  const roomId = getRoomId(event);
  requireStaffRoom(event.context.user!, roomId);
  const id = String(getQuery(event).attempt || "");
  const record = await get<{ snapshot: string | null }>(
    "SELECT snapshot FROM coin_detection_attempts WHERE id=? AND room_id=?",
    id,
    roomId,
  );
  if (!record?.snapshot) fail("No detection image is available.", 404);
  setHeader(event, "Content-Type", "image/jpeg");
  setHeader(event, "Cache-Control", "private, no-store");
  return Buffer.from(record.snapshot, "base64");
}, "rounds.settle");
