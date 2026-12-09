import { defineApiHandler } from "../../../utils/api";
import { playerDirectory } from "../../../utils/players";
export default defineApiHandler(playerDirectory, "players.view");
