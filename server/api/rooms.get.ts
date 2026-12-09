import type { RoomRecord } from "../types/records";
import { roomAccess } from "../utils/access";
import { all } from "../utils/db";
import { closeExpired, roomData } from "../utils/game";
import { assignedRoom, requirePermission } from "../utils/rbac";
import { defineApiHandler } from "../utils/api";
export default defineApiHandler(async (event) => {
  if (event.context.user?.role === "admin")
    requirePermission(event, "rooms.view");
  await closeExpired();
  return {
    rooms: await Promise.all(
      (await all<RoomRecord>("SELECT * FROM rooms"))
        .filter(
          (room) =>
            event.context.user?.role !== "admin" ||
            assignedRoom(event.context.user, room.id),
        )
        .map(async (room) => {
          const access = await roomAccess(room, event.context.user);
          return access
            ? { ...(await roomData(room, event.context.user)), access }
            : {
                id: room.id,
                name: room.name,
                subtitle: room.subtitle,
                visibility: "vip",
                locked: true,
              };
        }),
    ),
  };
});
