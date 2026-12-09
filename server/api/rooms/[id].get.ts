import { getRoomId, requireRoomAccess } from "../../utils/access";
import type { RoomRecord } from "../../types/records";
import type { Bet } from "../../../shared/types/game";
import { get, all } from "../../utils/db";
import { closeExpired, roomData } from "../../utils/game";
import { fail } from "../../utils/errors";
import { defineApiHandler } from "../../utils/api";
import { personalRoundResult } from "../../utils/personalResult";
export default defineApiHandler(async (event) => {
  await closeExpired();
  const room = (await get<RoomRecord>(
    "SELECT * FROM rooms WHERE id=?",
    getRoomId(event),
  ))!;
  if (!room) fail("Room not found.", 404);
  const access = await requireRoomAccess(room, event.context.user);
  return {
    personal_result:
      event.context.user?.role === "player" && room.status === "settled"
        ? await personalRoundResult(
            room.id,
            event.context.user.id,
            room.round_number,
          )
        : null,
    room: {
      ...(await roomData(room, event.context.user)),
      access,
    },
    bets: event.context.user!
      ? await all<Bet>(
          "SELECT * FROM bets WHERE room_id=? AND user_id=? ORDER BY id DESC LIMIT 50",
          room.id,
          event.context.user!.id,
        )
      : [],
  };
});
