import { requirePermission } from "../../../../utils/rbac";
import { get, run, transaction } from "../../../../utils/db";
import { findRoom, auditRoom } from "../../../../utils/access";
import { defineApiHandler, readJson } from "../../../../utils/api";
import { fail } from "../../../../utils/errors";
import { broadcast } from "../../../../utils/events";
import type { Invitation } from "../../../../../shared/types/game";
import { notifyPlayers } from "../../../../utils/notifications";
export default defineApiHandler(async (event) => {
  const { user_id, action } = await readJson<{
    user_id: number;
    action: "invite" | "revoke";
  }>(event);
  if (!Number.isSafeInteger(user_id) || !["invite", "revoke"].includes(action))
    fail("Choose a player and invitation action.");
  requirePermission(
    event,
    action === "invite" ? "invitations.create" : "invitations.revoke",
  );
  await transaction(async () => {
    const room = await findRoom(event, true);
    if (room.visibility !== "vip")
      fail("Invitations are only available for VIP rooms.");
    const user = await get<{
      name: string;
    }>(
      "SELECT first_name || ' ' || last_name name FROM users WHERE id=? AND role='player' AND verified=1",
      user_id,
    );
    if (!user) fail("Verified player not found.", 404);
    const existing = await get<Invitation>(
      "SELECT * FROM room_invitations WHERE room_id=? AND user_id=?",
      room.id,
      user_id,
    );
    if (action === "invite") {
      if (
        existing &&
        ["pending", "accepted", "revoking"].includes(existing.status)
      )
        fail("This player already has an active invitation.", 409);
      await run(
        "INSERT INTO room_invitations(room_id,user_id,status) VALUES(?,?,'pending') ON CONFLICT(room_id,user_id) DO UPDATE SET status='pending',revoke_round=NULL",
        room.id,
        user_id,
      );
      await notifyPlayers([user_id], {
        kind: "invitation",
        title: "You're invited",
        body: `You have an invitation to ${room.name}. Accept it to enter this VIP room.`,
        room_id: room.id,
      });
    } else {
      if (!existing || !["pending", "accepted"].includes(existing.status))
        fail("No active invitation to revoke.", 409);
      const pending =
        existing.status === "accepted" &&
        !!(await get(
          "SELECT id FROM bets WHERE room_id=? AND user_id=? AND round_number=? AND settled=0",
          room.id,
          user_id,
          room.round_number,
        ));
      await run(
        "UPDATE room_invitations SET status=?,revoke_round=? WHERE room_id=? AND user_id=?",
        pending ? "revoking" : "revoked",
        pending ? room.round_number : null,
        room.id,
        user_id,
      );
      await notifyPlayers([user_id], {
        kind: "access_changed",
        title: pending ? "VIP access is ending" : "VIP invitation withdrawn",
        body: pending
          ? `Your access to ${room.name} ends after round #${room.round_number} settles. Your existing bets will still settle; additional bets are disabled.`
          : `Your invitation or access to ${room.name} has ended.`,
        room_id: room.id,
      });
    }
    await auditRoom(
      event.context.user!.id,
      room.id,
      `${action === "invite" ? "Invited" : "Revoked invitation for"} ${user.name}`,
    );
  });
  broadcast();
  return { ok: true };
}, "admin");
