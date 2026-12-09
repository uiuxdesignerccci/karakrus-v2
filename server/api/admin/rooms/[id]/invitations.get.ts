import type { Invitation } from "../../../../../shared/types/game";
import { all } from "../../../../utils/db";
import { findRoom } from "../../../../utils/access";
import { defineApiHandler } from "../../../../utils/api";
export default defineApiHandler(async (event) => {
  const room = await findRoom(event);
  return {
    invitations: await all<Invitation>(
      "SELECT i.*,u.first_name || ' ' || u.last_name name,r.name room_name FROM room_invitations i JOIN users u ON u.id=i.user_id JOIN rooms r ON r.id=i.room_id WHERE i.room_id=? ORDER BY name,i.user_id",
      room.id,
    ),
  };
}, "invitations.view");
