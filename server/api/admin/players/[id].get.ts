import { defineApiHandler } from "../../../utils/api";
import { playerProfile, playerTarget } from "../../../utils/players";
export default defineApiHandler(
  async (event) => playerProfile(await playerTarget(event)),
  "players.view",
);
