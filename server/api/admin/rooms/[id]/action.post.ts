import { writeAudit } from "../../../../utils/audit";
import { requireStaffRoom, requirePermission } from "../../../../utils/rbac";
import { getRoomId } from "../../../../utils/access";
import type { RoomRecord } from "../../../../types/records";
import type { Side } from "../../../../../shared/types/game";
import { getForUpdate, run, transaction } from "../../../../utils/db";
import { settleRoom } from "../../../../utils/settlement";
import { closeExpired, startRound } from "../../../../utils/game";
import { broadcast } from "../../../../utils/events";
import { fail } from "../../../../utils/errors";
import { defineApiHandler, readJson } from "../../../../utils/api";
import { notifyFinalRound } from "../../../../utils/notifications";
export default defineApiHandler(async (event) => {
  const body = await readJson<{
    action: string;
    result: Side;
    round_number?: number;
  }>(event);
  const permissions = {
    start: "rounds.start",
    break: "rounds.break",
    final: "rounds.final",
    settle: "rounds.settle",
    auto_start: "rounds.start",
  } as const;
  if (!Object.hasOwn(permissions, body.action)) fail("Unknown room action.");
  event.context.auditOperation = `Room action: ${body.action}`;
  requirePermission(
    event,
    permissions[body.action as keyof typeof permissions],
  );
  await closeExpired();
  const { action, result } = body;
  await transaction(async () => {
    const room = (await getForUpdate<RoomRecord>(
      "SELECT * FROM rooms WHERE id=?",
      getRoomId(event),
    ))!;
    if (!room) fail("Room not found.", 404);
    requireStaffRoom(event.context.user!, room.id);
    if (action === "auto_start") {
      if (room.game_mode !== "algorithm")
        fail("Auto toss is available only in virtual rooms.");
      if (room.final && room.status !== "settled")
        fail("Wait for the final round to finish before restarting auto toss.");
      if (!room.auto_toss) {
        await run("UPDATE rooms SET auto_toss=1 WHERE id=?", room.id);
        if (["waiting", "settled", "break"].includes(room.status))
          await startRound(room);
      }
    } else if (
      action === "final" &&
      room.game_mode === "algorithm" &&
      (["betting", "waiting_players", "closed"].includes(room.status) || room.auto_toss)
    ) {
      if (
        !Number.isSafeInteger(body.round_number) ||
        body.round_number !== room.round_number
      )
        fail("This round has changed. Refresh before marking it final.", 409);
      await run(
        "UPDATE rooms SET final=1,auto_toss=0,next_round_at=NULL WHERE id=?",
        room.id,
      );
      if (!room.final) await notifyFinalRound({ ...room, final: 1 });
    } else if (action === "start" || action === "final") {
      if (!["waiting", "settled", "break"].includes(room.status))
        fail("Finish the current round before starting another.");
      if (room.final && room.status === "settled" && room.game_mode === "live")
        fail("The final round has finished. This room is ended.");
      if (room.final && room.status === "settled" && action === "final")
        fail(
          "This round is already final. Start betting or auto toss to resume.",
        );
      if (action === "start" && room.auto_toss)
        fail(
          "Mark the current round as final and let it finish before starting betting manually.",
        );
      if (action === "final")
        await run("UPDATE rooms SET auto_toss=0 WHERE id=?", room.id);
      await startRound(room, action === "final");
    } else if (action === "break") {
      if (room.auto_toss)
        fail(
          "Auto toss cannot be stopped with a break. Mark the current round as final instead.",
        );
      if (!["waiting", "settled"].includes(room.status) || room.final)
        fail("Breaks can begin only between non-final rounds.");
      await run(
        "UPDATE rooms SET status='break',auto_toss=0,next_round_at=NULL WHERE id=?",
        room.id,
      );
    } else if (action === "settle") {
      if (room.game_mode === "algorithm")
        fail("Virtual rooms settle their own coin tosses.");
      if (room.status !== "closed")
        fail("Wait for betting to close before confirming a result.");
      if (!["kara", "krus"].includes(result)) fail("Choose Kara or Krus.");
      if (
        !Number.isSafeInteger(body.round_number) ||
        body.round_number !== room.round_number
      )
        fail(
          "This round has changed. Refresh before confirming a result.",
          409,
        );
      await settleRoom(room, result, event.context.user!.id, "manual");
    } else fail("Unknown room action.");
    if (action !== "settle")
      await writeAudit(event.context.user!.id, room.id, action);
  });
  broadcast();
  return {
    ok: true,
  };
}, "admin");
