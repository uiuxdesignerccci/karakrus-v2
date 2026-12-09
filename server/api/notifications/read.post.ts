import { defineApiHandler, readJson } from "../../utils/api";
import { notificationPlayer } from "../../utils/notifications";
import { get, run, transaction } from "../../utils/db";
import { fail } from "../../utils/errors";
import { broadcast } from "../../utils/events";

export default defineApiHandler(async (event) => {
  const user = notificationPlayer(event);
  const { ids, all, through } = await readJson<{
    ids?: number[];
    all?: boolean;
    through?: number;
  }>(event);
  if (
    all !== true &&
    (!Array.isArray(ids) ||
      !ids.length ||
      ids.length > 100 ||
      ids.some((id) => !Number.isSafeInteger(id) || id <= 0))
  )
    fail("Choose notifications to mark as read.");
  if (all === true && (!Number.isSafeInteger(through) || through! < 0))
    fail("Choose the latest notification to mark as read.");
  await transaction(async () => {
    await run(
      `UPDATE player_notifications SET read_at=? WHERE user_id=? AND read_at IS NULL AND ${all === true ? "id<=?" : `id IN (${ids!.map(() => "?").join(",")})`}`,
      Date.now(),
      user.id,
      ...(all === true ? [through!] : ids!),
    );
  });
  const unreadCount = (await get<{ n: number }>(
    "SELECT COUNT(*) n FROM player_notifications WHERE user_id=? AND read_at IS NULL",
    user.id,
  ))!.n;
  broadcast();
  return { ok: true, unreadCount };
}, "user");
