import { setHeader } from "h3";
import { defineApiHandler } from "../../utils/api";
import { creditConfiguration } from "../../utils/creditConfig";

export default defineApiHandler((event) => {
  setHeader(event, "Cache-Control", "no-store");
  return creditConfiguration().catalogue;
});
