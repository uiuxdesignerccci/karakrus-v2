import type { DetectionEvidence } from "../../../../../shared/types/detection";
import type { RoomRecord } from "../../../../types/records";
import { defineApiHandler, readJson } from "../../../../utils/api";
import { getRoomId, auditRoom } from "../../../../utils/access";
import { get, getForUpdate, run, transaction } from "../../../../utils/db";
import { requireStaffRoom } from "../../../../utils/rbac";
import {
  createAttempt,
  latestAttempt,
  detectorRequest,
  validateProposal,
  stopSession,
} from "../../../../utils/detection";
import { settleRoom } from "../../../../utils/settlement";
import { broadcast } from "../../../../utils/events";
import { fail } from "../../../../utils/errors";
export default defineApiHandler(async (event) => {
  const body = await readJson<{
    action: string;
    round_number: number;
    attempt_id?: string;
  }>(event);
  if (!["retry", "stop", "confirm"].includes(body.action))
    fail("Choose retry, stop, or confirm.");
  const id = getRoomId(event);
  const room = await get<RoomRecord>("SELECT * FROM rooms WHERE id=?", id);
  if (!room) fail("Room not found.", 404);
  requireStaffRoom(event.context.user!, id);
  if (room.game_mode === "algorithm")
    fail("Virtual rooms do not use streams or coin detection.");
  // Fetch live evidence outside the financial transaction; recheck identity after locking.
  let evidence: DetectionEvidence | undefined;
  let live: Parameters<typeof validateProposal>[0] | undefined;
  if (body.action === "confirm") {
    const a = await latestAttempt(room);
    if (!a || a.id !== body.attempt_id || a.status !== "proposed")
      fail("This detected result is no longer available.", 409);
    try {
      live = await detectorRequest(`/sessions/${a.id}`);
      evidence = validateProposal(live, room.coin_detection_mode);
    } catch {
      fail(
        "The result is no longer fresh. Retry detection or confirm manually.",
        409,
      );
    }
  }
  let stopId: string | undefined;
  await transaction(async () => {
    const current = (await getForUpdate<RoomRecord>(
      "SELECT * FROM rooms WHERE id=?",
      id,
    ))!;
    if (
      !current ||
      current.status !== "closed" ||
      current.round_number !== body.round_number
    )
      fail("This round has changed. Refresh the room.", 409);
    if (current.coin_detection_mode === "off")
      fail("Coin detection is disabled.");
    const a = await latestAttempt(current);
    if (body.action === "retry") {
      if (current.stream_provider !== "srs")
        fail("The main SRS stream is unavailable.");
      if (a) {
        await run(
          "UPDATE coin_detection_attempts SET status='stopped',settle_at=NULL,message='Replaced by staff retry.' WHERE id=?",
          a.id,
        );
        stopId = a.id;
      }
      await createAttempt(current);
    } else {
      if (!a || a.id !== body.attempt_id)
        fail("This detection attempt has changed.", 409);
      stopId = a.id;
      if (body.action === "stop") {
        if (a.status === "settled")
          fail("This result has already settled.", 409);
        await run(
          "UPDATE coin_detection_attempts SET status='stopped',message='Stopped by staff. Retry to detect a new toss.',settle_at=NULL WHERE id=?",
          a.id,
        );
      } else {
        if (live)
          evidence = validateProposal(live, current.coin_detection_mode);
        if (
          a.status !== "proposed" ||
          !evidence ||
          !a.evidence ||
          JSON.stringify(JSON.parse(a.evidence)) !== JSON.stringify(evidence) ||
          current.srs_whep_url !== a.source_url ||
          current.stream_provider !== "srs"
        )
          fail("The detected result changed. Retry detection.", 409);
        await settleRoom(
          current,
          evidence.winner,
          event.context.user!.id,
          "assisted",
          a.id,
        );
      }
    }
    if (body.action !== "confirm")
      await auditRoom(
        event.context.user!.id,
        id,
        `${body.action === "retry" ? "Retried" : "Stopped"} coin detection`,
      );
  });
  broadcast();
  if (stopId) await stopSession(stopId);
  return { ok: true };
}, "rounds.settle");
