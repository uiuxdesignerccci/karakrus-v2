import { get } from "../../utils/db";
import { defineApiHandler } from "../../utils/api";
export default defineApiHandler(async (event) => {
  const user = event.context.user!;
  const scope = user.isSuperAdmin
    ? "1=1"
    : "room_id IN (SELECT room_id FROM staff_rooms WHERE user_id=?)";
  const args = user.isSuperAdmin ? [] : [user.id];
  return {
    users: user.isSuperAdmin
      ? (await get<{ n: number }>(
          "SELECT COUNT(*) n FROM users WHERE role='player' AND verified=1",
        ))!.n
      : (await get<{ n: number }>(
          `SELECT COUNT(DISTINCT user_id) n FROM bets WHERE ${scope}`,
          ...args,
        ))!.n,
    rounds: (await get<{ n: number }>(
      `SELECT COUNT(*) n FROM rounds WHERE ${scope}`,
      ...args,
    ))!.n,
    fees: (await get<{ n: number }>(
      `SELECT COALESCE(SUM(fee),0) n FROM rounds WHERE ${scope}`,
      ...args,
    ))!.n,
  };
}, "dashboard.view");
