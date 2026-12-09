import { requirePermission } from "../../../utils/rbac";
import { setResponseStatus } from "h3";
import { get, run, transaction } from "../../../utils/db";
import { findRoom, requireRoomAccess } from "../../../utils/access";
import { defineApiHandler, readJson } from "../../../utils/api";
import { fail } from "../../../utils/errors";
import { broadcastChat } from "../../../utils/events";
import { chatLimit } from "../../../utils/chat";
export default defineApiHandler(async (event) => {
  if (event.context.user?.role === "admin")
    requirePermission(event, "chat.send");
  const body = await readJson<{
    text: string;
  }>(event);
  if (
    typeof body.text !== "string" ||
    !body.text.trim() ||
    Array.from(body.text.trim()).length > 500
  )
    fail("Enter a message of 1–500 characters.");
  const roomId = await transaction(async () => {
    const room = await findRoom(event, true),
      user = event.context.user!;
    await requireRoomAccess(room, user);
    if (
      await get(
        "SELECT user_id FROM room_mutes WHERE room_id=? AND user_id=?",
        room.id,
        user.id,
      )
    )
      fail("You are muted in this room.", 403);
    chatLimit(user.id, room.id);
    await run(
      "INSERT INTO room_messages(room_id,user_id,text,created) VALUES(?,?,?,?)",
      room.id,
      user.id,
      body.text.trim(),
      Date.now(),
    );
    await run(
      "DELETE FROM room_messages WHERE room_id=? AND id NOT IN (SELECT id FROM room_messages WHERE room_id=? ORDER BY id DESC LIMIT 100)",
      room.id,
      room.id,
    );
    return room.id;
  });
  broadcastChat(roomId);
  setResponseStatus(event, 201);
  return { ok: true };
}, "user");
