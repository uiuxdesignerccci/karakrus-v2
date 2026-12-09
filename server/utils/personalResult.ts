import type { SettlementSummary, Side } from "../../shared/types/game";
import { get } from "./db";

export async function personalRoundResult(
  roomId: number,
  userId: number,
  roundNumber: number,
): Promise<SettlementSummary | null> {
  const row = await get<{
    result: Side;
    fee: number;
    amount: number;
    payout: number;
    winning_bets: number;
  }>(
    `SELECT r.result,r.fee,SUM(b.amount) amount,SUM(b.payout) payout,
      SUM(CASE WHEN b.side=r.result THEN 1 ELSE 0 END) winning_bets
     FROM rounds r JOIN bets b ON b.room_id=r.room_id AND b.round_number=r.round_number
     WHERE r.room_id=? AND r.round_number=? AND b.user_id=?
     GROUP BY r.result,r.fee HAVING MIN(b.settled)=1`,
    roomId,
    roundNumber,
    userId,
  );
  if (!row) return null;
  return {
    round_number: roundNumber,
    amount: Number(row.amount),
    payout: Number(row.payout),
    result: row.result,
    // Preserve historical refunds; new losses have a zero payout even without winners.
    outcome:
      Number(row.fee) === 0 &&
      Number(row.winning_bets) === 0 &&
      Number(row.payout) === Number(row.amount)
        ? "refund"
        : Number(row.winning_bets) > 0
          ? "win"
          : "loss",
  };
}
