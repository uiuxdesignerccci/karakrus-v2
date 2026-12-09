import { getRoomId, requireRoomAccess } from "../../../utils/access";
import type { UserRecord, RoomRecord } from "../../../types/records";
import type { Side } from "../../../../shared/types/game";
import { setResponseStatus } from "h3";
import { getForUpdate, run, transaction } from "../../../utils/db";
import { closeExpired } from "../../../utils/game";
import { broadcast } from "../../../utils/events";
import { fail } from "../../../utils/errors";
import { defineApiHandler, readJson } from "../../../utils/api";
export default defineApiHandler(async (event) => {
  const body = await readJson<{
    side: Side;
    amount: number;
    round_number?: number;
  }>(event);
  if (event.context.user!.role !== "player")
    fail("Use a player account to place bets.", 403);
  await closeExpired();
  const { side, amount, round_number } = body;
  if (!["kara", "krus"].includes(side) || !Number.isSafeInteger(amount))
    fail("Choose a side and a valid coin amount.");
  if (
    round_number !== undefined &&
    (!Number.isSafeInteger(round_number) || round_number < 1)
  )
    fail("Enter a valid round number.");
  await transaction(async () => {
    const room = (await getForUpdate<RoomRecord>(
      "SELECT * FROM rooms WHERE id=?",
      getRoomId(event),
    ))!;
    if (!room) fail("Room not found.", 404);
    await requireRoomAccess(room, event.context.user, true);
    if (round_number !== undefined && round_number !== room.round_number)
      fail(
        "This betting round has ended. Place a bet in the current round.",
        409,
      );
    if (room.status !== "waiting_players" && (room.status !== "betting" || (room.closes_at || 0) <= Date.now()))
      fail("Betting is closed. Wait for the next round.");
    if (amount < room.min_bet || amount > room.max_bet)
      fail(
        `Bet must be between ${room.min_bet / 100} and ${room.max_bet / 100} coins.`,
      );
    const user = (await getForUpdate<UserRecord>(
      "SELECT balance,active FROM users WHERE id=?",
      event.context.user!.id,
    ))!;
    if (!user.active) fail("This account is blocked.", 403);
    if (user.balance < amount) fail("Not enough coins");
    await run(
      "UPDATE users SET balance=balance-? WHERE id=?",
      amount,
      event.context.user!.id,
    );
    await run(
      "INSERT INTO bets(user_id,room_id,round_number,side,amount,created) VALUES(?,?,?,?,?,?)",
      event.context.user!.id,
      room.id,
      room.round_number,
      side,
      amount,
      Date.now(),
    );
    await run(
      `UPDATE rooms SET pool_${side}=pool_${side}+? WHERE id=?`,
      amount,
      room.id,
    );
  });
  broadcast();
  {
    setResponseStatus(event, 201);
    return {
      ok: true,
    };
  }
}, "user");
