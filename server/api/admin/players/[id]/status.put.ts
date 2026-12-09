import { defineApiHandler, readJson } from "../../../../utils/api";
import { getForUpdate, run } from "../../../../utils/db";
import { playerTarget } from "../../../../utils/players";
import { management } from "../../../../utils/rbac";
import { fail } from "../../../../utils/errors";
import { endUserSessions } from "../../../../utils/sessions";
import { writeAudit } from "../../../../utils/audit";
import { broadcast } from "../../../../utils/events";
export default defineApiHandler(async (event) => {
  const { active } = await readJson<{ active: boolean }>(event);
  if (typeof active !== "boolean") fail("Choose active or blocked.");
  await management(event, "players.set_status", async (actor) => {
    const id = await playerTarget(event);
    const player = (await getForUpdate<{ active: number }>(
      "SELECT active FROM users WHERE id=? AND role='player'",
      id,
    ))!;
    if (player.active === Number(active)) return;
    await run("UPDATE users SET active=? WHERE id=?", Number(active), id);
    if (!active) {
      await endUserSessions(id, "deactivated");
      await run("DELETE FROM password_recoveries WHERE user_id=?", id);
    }
    await writeAudit(
      actor.id,
      null,
      active ? "Unblocked player" : "Blocked player",
      { target: `Player #${id}` },
    );
  });
  broadcast();
  return { ok: true };
}, "players.set_status");
