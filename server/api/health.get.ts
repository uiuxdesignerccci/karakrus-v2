import { defineApiHandler } from "../utils/api";
export default defineApiHandler(async (event) => {
  return {
    ok: true,
    mode: "coins",
  };
});
