import { writeAudit } from "../../utils/audit";
import type { RoomInput } from "../../../shared/types/game";
import { setResponseStatus } from "h3";
import { all, get, run, transaction } from "../../utils/db";
import { notifyPlayers } from "../../utils/notifications";
import { validateRoom } from "../../utils/game";
import { broadcast } from "../../utils/events";
import { defineApiHandler, readJson } from "../../utils/api";
export default defineApiHandler(async (event) => {
  const body = await readJson<RoomInput>(event);
  const values = validateRoom(body);
  const id = await transaction(async () => {
    const id = Number(
      (await get<{
        id: number;
      }>(
        "INSERT INTO rooms(name,subtitle,duration,min_bet,max_bet,visibility,game_mode,auto_toss_delay,min_players) VALUES(?,?,?,?,?,?,?,?,?) RETURNING id",
        ...values,
      ))!.id,
    );
    await writeAudit(event.context.user!.id, id, "Created room");
    if (values[5] === "public") {
      const players = await all<{ id: number }>("SELECT id FROM users WHERE role='player' AND active=1 AND verified=1");
      await notifyPlayers(players.map((player) => player.id), {
        kind: "room_created", title: "New room", body: `${values[0]} is now in the lobby. Betting opens when the host starts a round.`,
        room_id: id, event_key: `room-created:${id}`,
      });
    }
    if (!event.context.user!.isSuperAdmin)
      await run(
        "INSERT INTO staff_rooms(user_id,room_id) VALUES(?,?)",
        event.context.user!.id,
        id,
      );
    return id;
  });
  broadcast();
  {
    setResponseStatus(event, 201);
    return {
      id,
    };
  }
}, "rooms.create");
