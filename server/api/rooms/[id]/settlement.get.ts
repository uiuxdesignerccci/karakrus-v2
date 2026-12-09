import { findRoom } from "../../../utils/access";
import { get } from "../../../utils/db";
import { defineApiHandler } from "../../../utils/api";
import { personalRoundResult } from "../../../utils/personalResult";
export default defineApiHandler(async (event) => {
  if (event.context.user!.role !== "player") return { summary: null };
  const room = await findRoom(event);
  const invitation = await get<{ revoke_round: number | null }>(
    "SELECT revoke_round FROM room_invitations WHERE room_id=? AND user_id=? AND status='revoked'",
    room.id,
    event.context.user!.id,
  );
  return {
    summary: invitation?.revoke_round
      ? await personalRoundResult(
          room.id,
          event.context.user!.id,
          invitation.revoke_round,
        )
      : null,
  };
}, "user");
