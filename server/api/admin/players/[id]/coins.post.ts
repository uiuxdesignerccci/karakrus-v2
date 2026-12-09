import { defineApiHandler, readJson } from "../../../../utils/api";
import { getForUpdate, run } from "../../../../utils/db";
import { playerTarget } from "../../../../utils/players";
import { management } from "../../../../utils/rbac";
import { fail } from "../../../../utils/errors";
import { writeAudit } from "../../../../utils/audit";
import { broadcast } from "../../../../utils/events";
import { notificationCoins, notifyPlayers } from "../../../../utils/notifications";

export default defineApiHandler(async (event) => {
  const { amount } = await readJson<{ amount: number }>(event);
  if (!Number.isSafeInteger(amount) || amount <= 0)
    fail("Enter a positive coin amount with at most two decimal places.");
  const balance = await management(
    event,
    "players.give_coins",
    async (actor) => {
      const id = await playerTarget(event);
      const player = (await getForUpdate<{ balance: number }>(
        "SELECT balance FROM users WHERE id=? AND role='player'",
        id,
      ))!;
      const next = player.balance + amount;
      if (!Number.isSafeInteger(next))
        fail("The resulting balance is too large.");
      await run("UPDATE users SET balance=balance+? WHERE id=?", amount, id);
      await notifyPlayers([id], {
        kind: "coins_received", title: "Coins received", body: `Staff added ${notificationCoins(amount)} coins to your account.`,
      });
      await writeAudit(
        actor.id,
        null,
        `Gave ${amount / 100} coins; balance ${next / 100} coins`,
        {
          target: `Player #${id}`,
        },
      );
      return next;
    },
  );
  broadcast();
  return { balance };
}, "players.give_coins");
