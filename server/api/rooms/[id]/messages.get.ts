import { requirePermission } from "../../../utils/rbac";
import { can } from "../../../../shared/utils/permissions";
import type {
  ChatMessage,
  ChatReaction,
  RoomMute,
} from "../../../../shared/types/game";
import { all, get } from "../../../utils/db";
import { findRoom, requireRoomAccess } from "../../../utils/access";
import { defineApiHandler } from "../../../utils/api";
export default defineApiHandler(async (event) => {
  if (event.context.user?.role === "admin")
    requirePermission(event, "chat.view");
  const room = await findRoom(event),
    user = event.context.user!;
  await requireRoomAccess(room, user);
  const messages = await all<ChatMessage>(
    "SELECT m.id,m.user_id,u.first_name || ' ' || u.last_name name,u.role,m.text,m.created FROM room_messages m JOIN users u ON u.id=m.user_id WHERE m.room_id=? ORDER BY m.id",
    room.id,
  );
  const reactions = await all<
    ChatReaction & {
      message_id: number;
    }
  >(
    "SELECT r.message_id,r.emoji,COUNT(*) count,MAX(CASE WHEN r.user_id=? THEN 1 ELSE 0 END) reacted FROM room_reactions r JOIN room_messages m ON m.id=r.message_id WHERE m.room_id=? GROUP BY r.message_id,r.emoji ORDER BY r.emoji",
    user.id,
    room.id,
  );
  const grouped = new Map<number, ChatReaction[]>();
  for (const reaction of reactions) {
    const entries = grouped.get(reaction.message_id) || [];
    entries.push({
      emoji: reaction.emoji,
      count: reaction.count,
      reacted: !!reaction.reacted,
    });
    grouped.set(reaction.message_id, entries);
  }
  return {
    messages: messages.map((message) => ({
      ...message,
      reactions: grouped.get(message.id) || [],
    })),
    muted: !!(await get(
      "SELECT user_id FROM room_mutes WHERE room_id=? AND user_id=?",
      room.id,
      user.id,
    )),
    mutes: can(user, "chat.mute")
      ? await all<RoomMute>(
          "SELECT m.user_id,u.first_name || ' ' || u.last_name name FROM room_mutes m JOIN users u ON u.id=m.user_id WHERE m.room_id=? ORDER BY name,m.user_id",
          room.id,
        )
      : [],
  };
}, "user");
