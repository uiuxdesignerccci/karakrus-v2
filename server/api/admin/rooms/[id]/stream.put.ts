import type { StreamInput } from "../../../../../shared/types/game";
import type { RoomRecord } from "../../../../types/records";
import { defineApiHandler, readJson } from "../../../../utils/api";
import { getForUpdate, run, transaction } from "../../../../utils/db";
import { getRoomId, auditRoom } from "../../../../utils/access";
import { broadcast } from "../../../../utils/events";
import { fail } from "../../../../utils/errors";
import { interruptDetection } from "../../../../utils/detection";
import { validateStream } from "../../../../utils/stream";
import { requireStaffRoom } from "../../../../utils/rbac";
export default defineApiHandler(async (event) => {
  const settings = validateStream(await readJson<StreamInput>(event));
  await transaction(async () => {
    const room = await getForUpdate<RoomRecord>(
      "SELECT * FROM rooms WHERE id=?",
      getRoomId(event),
    );
    if (!room) fail("Room not found.", 404);
    requireStaffRoom(event.context.user!, room.id);
    if (room.game_mode === "algorithm")
      fail("Virtual rooms do not use streams or coin detection.");
    await run(
      "UPDATE rooms SET stream_provider=?,srs_whep_url=? WHERE id=?",
      settings.stream_provider,
      settings.srs_whep_url,
      room.id,
    );
    if (
      room.stream_provider !== settings.stream_provider ||
      room.srs_whep_url !== settings.srs_whep_url
    )
      await interruptDetection(
        room.id,
        "The coin stream changed. Retry detection.",
      );
    await auditRoom(
      event.context.user!.id,
      room.id,
      `Updated streaming; source ${settings.stream_provider}`,
    );
  });
  broadcast();
  return { ok: true };
}, "streams.update");
