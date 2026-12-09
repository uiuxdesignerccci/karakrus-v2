import { getQuery, setHeader } from "h3";
import type { PlayerNotification } from "../../shared/types/notifications";
import type { SettlementSummary } from "../../shared/types/game";
import type { RoomRecord } from "../types/records";
import { defineApiHandler } from "../utils/api";
import { notificationPlayer } from "../utils/notifications";
import { all, get } from "../utils/db";
import { roomAccess } from "../utils/access";
import { fail } from "../utils/errors";

export default defineApiHandler(async (event) => {
  const user = notificationPlayer(event);
  setHeader(event, "Cache-Control", "private, no-store");
  const { before } = getQuery(event);
  if (
    before !== undefined &&
    (typeof before !== "string" ||
      !/^[1-9]\d*$/.test(before) ||
      !Number.isSafeInteger(Number(before)))
  )
    fail("Choose a valid notification cursor.");
  const counts = (await get<{ unread: number; latest: number }>(
    "SELECT COALESCE(SUM(CASE WHEN read_at IS NULL THEN 1 ELSE 0 END),0) unread,COALESCE(MAX(id),0) latest FROM player_notifications WHERE user_id=?",
    user.id,
  ))!;
  const rows = await all<
    Omit<PlayerNotification, "destination" | "settlement"> & {
      settlement: string | null;
    }
  >(
    `SELECT id,kind,title,body,room_id,round_number,settlement,created,read_at
     FROM player_notifications WHERE user_id=? AND id<=? ${before ? "AND id<?" : ""} ORDER BY id DESC LIMIT 31`,
    user.id,
    counts.latest,
    ...(before ? [Number(before)] : []),
  );
  const items: PlayerNotification[] = [];
  for (const row of rows.slice(0, 30)) {
    let destination = "/notifications";
    if (row.kind === "invitation" || row.kind === "access_changed")
      destination = "/invitations";
    else if (row.kind === "coins_received") destination = "/profile";
    else if (row.room_id) {
      const room = await get<RoomRecord>(
        "SELECT * FROM rooms WHERE id=?",
        row.room_id,
      );
      if (room && (await roomAccess(room, user)))
        destination = `/rooms/${row.room_id}`;
    }
    items.push({
      ...row,
      destination,
      settlement: row.settlement
        ? (JSON.parse(row.settlement) as SettlementSummary)
        : null,
    });
  }
  return {
    items,
    unreadCount: Number(counts.unread),
    latestId: counts.latest,
    nextCursor: rows.length > 30 ? items.at(-1)!.id : null,
  };
}, "user");
