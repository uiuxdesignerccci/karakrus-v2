import { writeAudit } from "./audit";
import type { RoomRecord } from "../types/records";
import type { Bet, Side } from "../../shared/types/game";
import { getForUpdate, all, run } from "./db";
import { notificationCoins, notifyPlayers } from "./notifications";
import { personalRoundResult } from "./personalResult";

/** Caller holds the room lock inside a transaction. All payout paths use this function. */
export async function settleRoom(
  room: RoomRecord,
  result: Side,
  actor: number | null,
  source: "manual" | "assisted" | "automatic" | "algorithm",
  attemptId?: string,
) {
  const bets = await all<Bet>(
    "SELECT * FROM bets WHERE room_id=? AND round_number=? ORDER BY id",
    room.id,
    room.round_number,
  );
  const total = room.pool_kara + room.pool_krus;
  const winningPool = room[`pool_${result}`];
  const fee = winningPool ? Math.ceil((total * 5) / 100) : 0;
  const distributable = total - fee;
  const winners = bets.filter((b) => b.side === result);
  const payouts = winners.map((b) => ({
    id: b.id,
    amount: Number(
      (BigInt(b.amount) * BigInt(distributable)) / BigInt(winningPool),
    ),
    remainder: (BigInt(b.amount) * BigInt(distributable)) % BigInt(winningPool),
  }));
  let remaining = distributable - payouts.reduce((sum, p) => sum + p.amount, 0);
  payouts.sort((a, b) =>
    a.remainder === b.remainder
      ? a.id - b.id
      : a.remainder > b.remainder
        ? -1
        : 1,
  );
  for (const p of payouts) {
    if (remaining-- > 0) p.amount++;
  }
  // Lock accounts in one order even when different rooms share players.
  for (const id of [...new Set(bets.map((bet) => bet.user_id))].sort(
    (a, b) => a - b,
  ))
    await getForUpdate("SELECT id FROM users WHERE id=?", id);
  for (const bet of bets) {
    const payout = payouts.find((p) => p.id === bet.id)?.amount || 0;
    await run(
      "UPDATE users SET balance=balance+? WHERE id=?",
      payout,
      bet.user_id,
    );
    await run("UPDATE bets SET payout=?,settled=1 WHERE id=?", payout, bet.id);
  }
  await run(
    "INSERT INTO rounds(room_id,round_number,result,pool,fee,created,coin_faces) VALUES(?,?,?,?,?,?,?)",
    room.id,
    room.round_number,
    result,
    total,
    fee,
    Date.now(),
    source === "algorithm" ? room.coin_faces : null,
  );
  const removals = await all<{
    user_id: number;
  }>(
    "SELECT user_id FROM room_invitations WHERE room_id=? AND status='revoking' AND revoke_round=?",
    room.id,
    room.round_number,
  );
  await run(
    "UPDATE room_invitations SET status='revoked' WHERE room_id=? AND status='revoking' AND revoke_round=?",
    room.id,
    room.round_number,
  );
  for (const removal of removals)
    await writeAudit(
      actor,
      room.id,
      `Completed access removal for player #${removal.user_id}`,
      { actorKind: actor === null ? "system" : "staff" },
    );
  await run(
    "UPDATE rooms SET status='settled',result=? WHERE id=?",
    result,
    room.id,
  );
  for (const userId of [...new Set(bets.map((bet) => bet.user_id))]) {
    const summary = await personalRoundResult(room.id, userId, room.round_number);
    if (!summary) continue;
    const net = summary.payout - summary.amount;
    await notifyPlayers([userId], {
      kind: "bet_result", title: summary.outcome === "win" ? "Winning bet settled" : summary.outcome === "refund" ? "Bet refunded" : "Bet lost",
      body: `${room.name} · Round #${room.round_number}: ${result.toUpperCase()}. Staked ${notificationCoins(summary.amount)} coins; paid ${notificationCoins(summary.payout)} coins; net ${net > 0 ? "+" : ""}${notificationCoins(net)} coins.`,
      room_id: room.id, round_number: room.round_number, settlement: summary, event_key: `result:${room.id}:${room.round_number}`,
    });
  }
  for (const removal of removals)
    await notifyPlayers([removal.user_id], {
      kind: "access_changed", title: "VIP access ended", body: `Your bets in ${room.name} have settled and your room access has ended. Your personal result remains in your notifications.`,
      room_id: room.id, round_number: room.round_number, event_key: `access-ended:${room.id}:${room.round_number}`,
    });
  if (room.final) {
    const recipients = await all<{ user_id: number }>("SELECT user_id FROM player_notifications WHERE room_id=? AND round_number=? AND kind='final_round'", room.id, room.round_number);
    await notifyPlayers(recipients.map((row) => row.user_id), {
      kind: "room_ended", title: "Room session ended",
      body: room.game_mode === "algorithm" ? `${room.name}'s final round has settled. Waiting for staff to reopen betting.` : `${room.name}'s final round has settled. This session has ended.`,
      room_id: room.id, round_number: room.round_number, event_key: `ended:${room.id}:${room.round_number}`,
    });
  }
  await run(
    "UPDATE coin_detection_attempts SET status=CASE WHEN id=? THEN 'settled' ELSE 'stopped' END,settle_at=NULL,message='Round settled.' WHERE room_id=? AND round_number=? AND status NOT IN ('settled','stopped','unavailable')",
    attemptId || "",
    room.id,
    room.round_number,
  );
  await writeAudit(
    actor,
    room.id,
    `Confirmed ${result.toUpperCase()} (${source === "algorithm" ? "virtual" : source}${attemptId ? `; detection ${attemptId}` : ""})`,
    {
      actorKind:
        source === "algorithm"
          ? "system"
          : source === "automatic"
            ? "detector"
            : "staff",
    },
  );
}
