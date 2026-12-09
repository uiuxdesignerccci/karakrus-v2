import { getRoomId, requireRoomAccess } from "../../../utils/access";
import type { RoomRecord } from "../../../types/records";
import { all, getForUpdate, run, transaction } from "../../../utils/db";
import { closeExpired } from "../../../utils/game";
import { broadcast } from "../../../utils/events";
import { fail } from "../../../utils/errors";
import { defineApiHandler, readJson } from "../../../utils/api";

/**
 * Reset: take back every bet the player placed in the current round and
 * refund it. Only while betting is still open; once it closes, bets are locked.
 */
export default defineApiHandler(async (event) => {
  const body = await readJson<{ round_number?: number }>(event);
  if (event.context.user!.role !== "player")
    fail("Use a player account to manage bets.", 403);
  await closeExpired();
  const { round_number } = body;
  if (
    round_number !== undefined &&
    (!Number.isSafeInteger(round_number) || round_number < 1)
  )
    fail("Enter a valid round number.");
  const refunded = await transaction(async () => {
    const room = (await getForUpdate<RoomRecord>(
      "SELECT * FROM rooms WHERE id=?",
      getRoomId(event),
    ))!;
    if (!room) fail("Room not found.", 404);
    await requireRoomAccess(room, event.context.user, true);
    if (round_number !== undefined && round_number !== room.round_number)
      fail("This betting round has ended.", 409);
    if (
      room.status !== "waiting_players" &&
      (room.status !== "betting" || (room.closes_at || 0) <= Date.now())
    )
      fail("Betting is closed. Your bets are locked in.");
    const bets = await all<{ side: "kara" | "krus"; amount: number }>(
      "SELECT side,amount FROM bets WHERE room_id=? AND user_id=? AND round_number=? AND settled=0",
      room.id,
      event.context.user!.id,
      room.round_number,
    );
    const total = { kara: 0, krus: 0 };
    for (const bet of bets) total[bet.side] += bet.amount;
    const sum = total.kara + total.krus;
    if (!sum) return 0;
    await run(
      "DELETE FROM bets WHERE room_id=? AND user_id=? AND round_number=? AND settled=0",
      room.id,
      event.context.user!.id,
      room.round_number,
    );
    await run(
      "UPDATE rooms SET pool_kara=pool_kara-?, pool_krus=pool_krus-? WHERE id=?",
      total.kara,
      total.krus,
      room.id,
    );
    await run(
      "UPDATE users SET balance=balance+? WHERE id=?",
      sum,
      event.context.user!.id,
    );
    return sum;
  });
  broadcast();
  return { ok: true, refunded };
}, "user");
