import { Readable } from "node:stream";
import { sendStream, setHeaders } from "h3";
import { defineApiHandler } from "../../../utils/api";
import { requirePermission } from "../../../utils/rbac";
import { get } from "../../../utils/db";
import { writeAudit } from "../../../utils/audit";
import {
  auditFilters,
  auditFrom,
  auditRows,
  auditWhere,
} from "../../../utils/auditQuery";
import { auditCsvHeader, auditCsvRow, csvLine } from "../../../utils/auditCsv";
export default defineApiHandler(async (event) => {
  const actor = requirePermission(event, "audit.export");
  const { conditions, values } = auditFilters(event);
  const maximum = (await get<{ id: number | null }>(
    `SELECT MAX(a.id) id ${auditFrom} ${auditWhere(conditions)}`,
    ...values,
  ))!.id;
  async function* content() {
    yield "\uFEFF" + csvLine(auditCsvHeader);
    let before: number | undefined;
    let count = 0;
    if (maximum !== null) {
      while (true) {
        const rows = await auditRows(
          [
            ...conditions,
            "a.id<=?",
            ...(before === undefined ? [] : ["a.id<?"]),
          ],
          [...values, maximum, ...(before === undefined ? [] : [before])],
          1000,
        );
        for (const entry of rows) {
          yield auditCsvRow(entry);
          count++;
        }
        if (rows.length < 1000) break;
        before = rows.at(-1)!.id;
      }
    }
    await writeAudit(actor.id, null, "Exported audit trail", {
      target: `CSV; ${count} records`,
    });
  }
  const stamp = new Date(Date.now() + 8 * 3600000)
    .toISOString()
    .replaceAll(/[-:]/g, "")
    .slice(0, 15);
  setHeaders(event, {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="audit-trail-${stamp}.csv"`,
    "Cache-Control": "private, no-store",
  });
  return sendStream(event, Readable.from(content()));
}, "audit.view");
