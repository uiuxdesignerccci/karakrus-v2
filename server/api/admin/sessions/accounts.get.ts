import { getQuery } from "h3";
import type { SessionAccountOption } from "../../../../shared/types/game";
import { defineApiHandler } from "../../../utils/api";
import { all } from "../../../utils/db";
import { fail } from "../../../utils/errors";
export default defineApiHandler(async (event) => {
  if (!event.context.user?.isSuperAdmin)
    fail("Super Admin access required.", 403);
  const { role, search = "" } = getQuery(event);
  if (role !== "player" && role !== "admin") fail("Choose admins or players.");
  if (typeof search !== "string" || search.length > 100)
    fail("Use at most 100 characters to search accounts.");
  return {
    accounts: await all<SessionAccountOption>(
      `SELECT id,first_name || ' ' || last_name || ' · ' || email label FROM users
     WHERE role=? AND lower(first_name || ' ' || last_name || ' ' || email) LIKE ?
     ORDER BY first_name,last_name,id LIMIT 30`,
      role,
      `%${search.trim().toLowerCase()}%`,
    ),
  };
}, "admin");
