import type { Invitation } from "../../shared/types/game";
import { all } from "../utils/db";
import { defineApiHandler } from "../utils/api";
export default defineApiHandler(
  async (event) => ({
    invitations: await all<Invitation>(
      "SELECT i.*,u.first_name || ' ' || u.last_name name,r.name room_name FROM room_invitations i JOIN users u ON u.id=i.user_id JOIN rooms r ON r.id=i.room_id WHERE i.user_id=? AND r.visibility='vip' ORDER BY i.room_id DESC",
      event.context.user!.id,
    ),
  }),
  "user",
);
