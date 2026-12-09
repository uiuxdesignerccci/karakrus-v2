import { defineApiHandler } from "../../../utils/api";
import { updatePresence } from "../../../utils/presence";
export default defineApiHandler((event) => updatePresence(event, true), "user");
