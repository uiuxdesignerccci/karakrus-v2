import { defineApiHandler } from "../../../../utils/api";
import { playerActivities, playerTarget } from "../../../../utils/players";
export default defineApiHandler(
  async (event) => playerActivities(event, await playerTarget(event)),
  "players.view",
);
