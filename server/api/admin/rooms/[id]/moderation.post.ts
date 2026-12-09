import { requirePermission } from "../../../../utils/rbac";
import { get, run, transaction } from "../../../../utils/db";
import { findRoom, auditRoom } from "../../../../utils/access";
import { defineApiHandler, readJson } from "../../../../utils/api";
import { fail } from "../../../../utils/errors";
import { broadcastChat } from "../../../../utils/events";
export default defineApiHandler(async (event) => {
  const { action, user_id, message_id } = await readJson<{
    action: "delete" | "mute" | "unmute";
    user_id?: number;
    message_id?: number;
  }>(event);
  if (!["delete", "mute", "unmute"].includes(action))
    fail("Choose a moderation action.");
  requirePermission(event, action === "delete" ? "chat.delete" : "chat.mute");
  const roomId = await transaction(async () => {
    const room = await findRoom(event, true);
    if (action === "delete") {
      if (!Number.isSafeInteger(message_id)) fail("Choose a message.");
      if (
        !(
          await run(
            "DELETE FROM room_messages WHERE id=? AND room_id=?",
            message_id!,
            room.id,
          )
        ).changes
      )
        fail("Message not found.", 404);
    } else if (action === "mute" || action === "unmute") {
      if (
        !Number.isSafeInteger(user_id) ||
        !(await get(
          "SELECT id FROM users WHERE id=? AND role='player'",
          user_id!,
        ))
      )
        fail("Player not found.", 404);
      if (action === "mute")
        await run(
          "INSERT INTO room_mutes(room_id,user_id) VALUES(?,?) ON CONFLICT(room_id,user_id) DO NOTHING",
          room.id,
          user_id!,
        );
      else
        await run(
          "DELETE FROM room_mutes WHERE room_id=? AND user_id=?",
          room.id,
          user_id!,
        );
    } else fail("Choose a moderation action.");
    await auditRoom(
      event.context.user!.id,
      room.id,
      `Chat ${action}: ${action === "delete" ? `message #${message_id}` : `player #${user_id}`}`,
    );
    return room.id;
  });
  broadcastChat(roomId);
  return { ok: true };
}, "admin");
