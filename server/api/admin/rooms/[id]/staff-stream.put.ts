import type { StaffStreamSettings } from "../../../../../shared/types/game";
import { defineApiHandler, readJson } from "../../../../utils/api";
import { auditRoom, findRoom } from "../../../../utils/access";
import { run, transaction } from "../../../../utils/db";
import { fail } from "../../../../utils/errors";
import { broadcast } from "../../../../utils/events";
import { validateStaffStream } from "../../../../utils/stream";
export default defineApiHandler(async (event) => {
  const settings = validateStaffStream(
    await readJson<StaffStreamSettings>(event),
  );
  await transaction(async () => {
    const room = await findRoom(event, true);
    if (room.game_mode === "algorithm")
      fail("Virtual rooms do not use operator feeds.");
    await run(
      "UPDATE rooms SET staff_stream_provider=?,staff_srs_whep_url=? WHERE id=?",
      settings.staff_stream_provider,
      settings.staff_srs_whep_url,
      room.id,
    );
    await auditRoom(
      event.context.user!.id,
      room.id,
      `Updated staff streaming; source ${settings.staff_stream_provider}`,
    );
  });
  broadcast();
  return { ok: true };
}, "staff_streams.update");
