import type { Audit } from "../../shared/types/game";
export const auditCsvHeader = [
  "ID",
  "Time (Asia/Manila)",
  "Actor",
  "Actor type",
  "Room",
  "Target",
  "Action",
  "Outcome",
  "HTTP status",
  "Failure reason",
];
export function csvLine(values: unknown[]) {
  return (
    values
      .map((value) => {
        let text = value == null ? "" : String(value);
        // Quoting alone does not prevent spreadsheet formula execution.
        if (/^[\s\uFEFF]*[=+@-]|^[\t\r\n]/u.test(text)) text = "'" + text;
        return '"' + text.replaceAll('"', '""') + '"';
      })
      .join(",") + "\r\n"
  );
}
export function auditCsvRow(entry: Audit) {
  const timestamp = entry.created == null ? NaN : entry.created + 8 * 3600000;
  const time = Number.isFinite(new Date(timestamp).getTime())
    ? new Date(timestamp).toISOString().replace("Z", "+08:00")
    : "";
  return csvLine([
    entry.id,
    time,
    entry.name,
    entry.actor_kind,
    entry.room_name,
    entry.target,
    entry.action,
    entry.outcome,
    entry.status,
    entry.reason,
  ]);
}
