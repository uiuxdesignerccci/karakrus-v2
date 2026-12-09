import { getQuery, setHeader } from "h3";
import { defineApiHandler } from "../../../utils/api";
import { creditHistory } from "../../../utils/creditHistory";

export default defineApiHandler((event) => {
  setHeader(event, "Cache-Control", "private, no-store");
  return creditHistory(getQuery(event));
}, "payments.view");
