import { defineApiHandler } from "../utils/api";
import { fail } from "../utils/errors";
export default defineApiHandler(() => {
  fail("Endpoint not found.", 404);
});
