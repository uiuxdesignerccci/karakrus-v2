import { requireStaffRoom } from "../../../utils/rbac";
import type { RoomRecord } from "../../../types/records";
import type { RoomInput } from "../../../../shared/types/game";
import { getForUpdate, run, transaction } from "../../../utils/db";
import {
  closeExpired,
  validateMinPlayers,
  validateRoom,
} from "../../../utils/game";
import { broadcast } from "../../../utils/events";
import { getRoomId, auditRoom } from "../../../utils/access";
import { fail } from "../../../utils/errors";
import { defineApiHandler, readJson } from "../../../utils/api";
export default defineApiHandler(async (event) => {
  const body = await readJson<Partial<RoomInput>>(event);
  await transaction(async () => {
    const room = (await getForUpdate<RoomRecord>(
      "SELECT * FROM rooms WHERE id=?",
      getRoomId(event),
    ))!;
    if (!room) fail("Room not found.", 404);
    requireStaffRoom(event.context.user!, room.id);
    if (Object.keys(body).length === 1 && Object.hasOwn(body, "min_players")) {
      validateMinPlayers(body.min_players);
      if (
        ["betting", "closed"].includes(room.status) ||
        (room.auto_toss && room.status !== "waiting_players")
      )
        fail(
          "Change the minimum between rounds or while waiting for players.",
          409,
        );
      await run(
        "UPDATE rooms SET min_players=? WHERE id=?",
        body.min_players!,
        room.id,
      );
      await auditRoom(
        event.context.user!.id,
        room.id,
        `Updated minimum players to ${body.min_players}`,
      );
      return;
    }
    if (room.status === "waiting_players")
      fail("Only the minimum players can change while waiting.", 409);
    const values = validateRoom({
      ...(body as RoomInput),
      min_players: Object.hasOwn(body, "min_players")
        ? body.min_players
        : room.min_players,
      game_mode: body.game_mode ?? room.game_mode,
      auto_toss_delay: body.auto_toss_delay ?? room.auto_toss_delay,
    });
    if (values[6] !== room.game_mode)
      fail(
        "Room type cannot change after creation. Create a new room instead.",
      );
    if (room.auto_toss)
      fail(
        "Mark the current round as final and let it finish before editing room settings.",
      );
    if (["betting", "closed"].includes(room.status))
      fail("Finish this round before editing room settings.");
    await run(
      "UPDATE rooms SET name=?,subtitle=?,duration=?,min_bet=?,max_bet=?,visibility=?,game_mode=?,auto_toss_delay=?,min_players=? WHERE id=?",
      ...values,
      room.id,
    );
    await auditRoom(
      event.context.user!.id,
      room.id,
      `Updated room settings; visibility ${values[5]}`,
    );
  });
  await closeExpired();
  broadcast();
  return {
    ok: true,
  };
}, "rooms.update");
