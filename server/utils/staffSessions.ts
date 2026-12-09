import { getRouterParam, type H3Event } from "h3";
import { get } from "./db";
import { fail } from "./errors";
export async function staffSessionTarget(event: H3Event) {
  if (!event.context.user?.isSuperAdmin)
    fail("Super Admin access required.", 403);
  const id = Number(getRouterParam(event, "id"));
  if (
    !Number.isSafeInteger(id) ||
    id < 1 ||
    !(await get("SELECT id FROM users WHERE id=? AND role='admin'", id))
  )
    fail("Staff account not found.", 404);
  return id;
}
