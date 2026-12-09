import { getQuery, setHeader } from "h3";
import { all, get } from "../../utils/db";
import { defineApiHandler } from "../../utils/api";
import {
  auditFilters,
  auditFrom,
  auditInteger,
  auditRows,
  auditWhere,
} from "../../utils/auditQuery";
import { fail } from "../../utils/errors";
export default defineApiHandler(async (event) => {
  const query = getQuery(event);
  const page = query.page === undefined ? 1 : auditInteger(query.page, "page");
  const pageSize = 10;
  const offset = (page - 1) * pageSize;
  if (!Number.isSafeInteger(offset)) fail("Choose a valid page.");
  const { conditions, values } = auditFilters(event);
  if (query.before !== undefined) {
    conditions.push("a.id<?");
    values.push(auditInteger(query.before, "audit cursor"));
  }
  const total = (await get<{ total: number }>(
    `SELECT COUNT(*) total ${auditFrom} ${auditWhere(conditions)}`,
    ...values,
  ))!.total;
  const audit = await auditRows(conditions, values, pageSize, offset);
  const user = event.context.user!;
  const rooms = await all<{ id: number; name: string }>(
    `SELECT id,name FROM rooms ${user.isSuperAdmin ? "" : "WHERE id IN (SELECT room_id FROM staff_rooms WHERE user_id=?)"} ORDER BY name,id`,
    ...(user.isSuperAdmin ? [] : [user.id]),
  );
  setHeader(event, "Cache-Control", "private, no-store");
  return {
    audit,
    nextCursor:
      offset + audit.length < total ? (audit.at(-1)?.id ?? null) : null,
    page,
    pageSize,
    total,
    rooms,
  };
}, "audit.view");
