import type { Room } from "../types/game";

export function bettingOpen(
  room: Pick<Room, "status" | "closes_at" | "players_needed">,
  now = Date.now(),
) {
  return (
    room.status === "waiting_players" ||
    (room.status === "betting" &&
      ((room.closes_at ?? 0) > now || room.players_needed > 0))
  );
}
