import { getQuery } from "h3";
import { all } from "../../utils/db";
import { defineApiHandler } from "../../utils/api";
export default defineApiHandler(async (event) => {
  const search = getQuery(event).search;
  if (typeof search !== "string" || !search.trim()) return { players: [] };
  return {
    players: await all<{
      id: number;
      name: string;
      email: string;
    }>(
      "SELECT id,first_name || ' ' || last_name name,email FROM users WHERE role='player' AND verified=1 AND lower(first_name || ' ' || last_name || ' ' || email) LIKE lower(?) ESCAPE '\\' ORDER BY name,id LIMIT 20",
      "%" +
        search
          .trim()
          .slice(0, 60)
          .replace(/[\\%_]/g, "\\$&") +
        "%",
    ),
  };
}, "players.search");
