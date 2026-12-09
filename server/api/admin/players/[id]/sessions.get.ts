import { defineApiHandler } from "../../../../utils/api";
import { playerTarget } from "../../../../utils/players";
import { listSessions } from "../../../../utils/sessions";
export default defineApiHandler(
  async (event) => listSessions(event, await playerTarget(event)),
  "players.view",
);
