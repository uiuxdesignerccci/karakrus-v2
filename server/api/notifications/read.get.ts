import { getQuery, setHeader } from "h3";
import { defineApiHandler } from "../../utils/api";
import { notificationPlayer } from "../../utils/notifications";
import { all } from "../../utils/db";
import { fail } from "../../utils/errors";

export default defineApiHandler(async (event) => {
  const user = notificationPlayer(event);
  setHeader(event, "Cache-Control", "private, no-store");
  const value = getQuery(event).ids;
  if (typeof value !== "string" || !/^[1-9]\d*(,[1-9]\d*){0,99}$/.test(value))
    fail("Choose up to 100 notification IDs.");
  const ids = value.split(",").map(Number);
  if (ids.some((id) => !Number.isSafeInteger(id)))
    fail("Invalid notification ID.");
  return {
    items: await all<{ id: number; read_at: number | null }>(
      `SELECT id,read_at FROM player_notifications WHERE user_id=? AND id IN (${ids.map(() => "?").join(",")})`,
      user.id,
      ...ids,
    ),
  };
}, "user");
