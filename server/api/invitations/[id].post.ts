import { getRouterParam } from "h3";
import { get, getForUpdate, run, transaction } from "../../utils/db";
import { defineApiHandler, readJson } from "../../utils/api";
import { fail } from "../../utils/errors";
import { broadcast } from "../../utils/events";
import { auditRoom } from "../../utils/access";
export default defineApiHandler(async (event) => {
  const { action } = await readJson<{
    action: "accept" | "decline";
  }>(event);
  if (!["accept", "decline"].includes(action))
    fail("Choose accept or decline.");
  const roomId = Number(getRouterParam(event, "id"));
  if (!Number.isSafeInteger(roomId)) fail("Invalid room.");
  await transaction(async () => {
    await getForUpdate("SELECT id FROM rooms WHERE id=?", roomId);
    if (
      !(await get(
        "SELECT i.room_id FROM room_invitations i JOIN rooms r ON r.id=i.room_id WHERE i.room_id=? AND i.user_id=? AND i.status='pending' AND r.visibility='vip'",
        roomId,
        event.context.user!.id,
      ))
    )
      fail("Pending invitation not found.", 404);
    await run(
      "UPDATE room_invitations SET status=? WHERE room_id=? AND user_id=?",
      action === "accept" ? "accepted" : "declined",
      roomId,
      event.context.user!.id,
    );
    // The audit actor is the player accepting or declining their own invitation.
    await auditRoom(
      event.context.user!.id,
      roomId,
      `${action === "accept" ? "Accepted" : "Declined"} own invitation`,
    );
  });
  broadcast();
  return { ok: true };
}, "user");
