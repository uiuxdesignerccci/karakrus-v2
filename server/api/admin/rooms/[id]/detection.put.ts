import type { DetectionSettings } from "../../../../../shared/types/detection";
import type { RoomRecord } from "../../../../types/records";
import { defineApiHandler, readJson } from "../../../../utils/api";
import { getRoomId, auditRoom } from "../../../../utils/access";
import { getForUpdate, run, transaction } from "../../../../utils/db";
import { requireStaffRoom, requirePermission } from "../../../../utils/rbac";
import {
  validateDetectionSettings,
  detectorCapabilities,
  requireDetectionMode,
} from "../../../../utils/detection";
import { broadcast } from "../../../../utils/events";
import { fail } from "../../../../utils/errors";
export default defineApiHandler(async (event) => {
  const settings = validateDetectionSettings(
    await readJson<DetectionSettings>(event),
  );
  if (settings.mode === "automatic") requirePermission(event, "rounds.settle");
  if (settings.mode !== "off")
    requireDetectionMode(await detectorCapabilities(), settings.mode);
  await transaction(async () => {
    const room = await getForUpdate<RoomRecord>(
      "SELECT * FROM rooms WHERE id=?",
      getRoomId(event),
    );
    if (!room) fail("Room not found.", 404);
    requireStaffRoom(event.context.user!, room.id);
    if (room.game_mode === "algorithm")
      fail("Virtual rooms do not use streams or coin detection.");
    if (["betting", "closed"].includes(room.status))
      fail("Detection settings can be changed between rounds.");
    if (settings.mode !== "off" && room.stream_provider !== "srs")
      fail("Configure the main SRS coin stream first.");
    await run(
      "UPDATE rooms SET coin_detection_mode=?,coin_detection_roi=? WHERE id=?",
      settings.mode,
      JSON.stringify(settings.roi),
      room.id,
    );
    await auditRoom(
      event.context.user!.id,
      room.id,
      `Updated coin detection: ${settings.mode}`,
    );
  });
  broadcast();
  return { ok: true };
}, "rooms.update");
