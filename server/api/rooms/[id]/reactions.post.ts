import { requirePermission } from "../../../utils/rbac";
import {
  CHAT_REACTIONS,
  type ReactionEmoji,
} from "../../../../shared/types/game";
import { get, run, transaction } from "../../../utils/db";
import { findRoom, requireRoomAccess } from "../../../utils/access";
import { defineApiHandler, readJson } from "../../../utils/api";
import { fail } from "../../../utils/errors";
import { broadcastChat } from "../../../utils/events";
import { chatLimit } from "../../../utils/chat";
export default defineApiHandler(async (event) => {
  if (event.context.user?.role === "admin")
    requirePermission(event, "chat.send");
  const { message_id, emoji } = await readJson<{
    message_id: number;
    emoji: ReactionEmoji | null;
  }>(event);
  if (
    !Number.isSafeInteger(message_id) ||
    (emoji !== null && !CHAT_REACTIONS.includes(emoji))
  )
    fail("Choose a message and a supported reaction.");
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
    if (
      !(await get(
        "SELECT id FROM room_messages WHERE id=? AND room_id=?",
        message_id,
        room.id,
      ))
    )
      fail("Message not found.", 404);
    chatLimit(user.id, room.id, "reaction");
    if (emoji === null)
      await run(
        "DELETE FROM room_reactions WHERE message_id=? AND user_id=?",
        message_id,
        user.id,
      );
    else
      await run(
        "INSERT INTO room_reactions(message_id,user_id,emoji) VALUES(?,?,?) ON CONFLICT(message_id,user_id) DO UPDATE SET emoji=excluded.emoji",
        message_id,
        user.id,
        emoji,
      );
    return room.id;
  });
  broadcastChat(roomId);
  return { ok: true };
}, "user");
