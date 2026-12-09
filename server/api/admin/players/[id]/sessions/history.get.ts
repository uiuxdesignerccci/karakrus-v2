import { defineApiHandler } from "../../../../../utils/api";
import { playerTarget } from "../../../../../utils/players";
import { sessionHistory } from "../../../../../utils/sessions";
export default defineApiHandler(
  async (event) => sessionHistory(event, await playerTarget(event)),
  "players.view",
);
