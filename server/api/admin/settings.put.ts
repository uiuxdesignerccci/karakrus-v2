import { writeAudit } from "../../utils/audit";
import { run } from "../../utils/db";
import { management } from "../../utils/rbac";
import { broadcast } from "../../utils/events";
import { fail } from "../../utils/errors";
import { defineApiHandler, readJson } from "../../utils/api";
export default defineApiHandler(async (event) => {
  const body = await readJson<{
    announcement?: string;
    startingBalance?: number;
  }>(event);
  const hasAnnouncement = Object.hasOwn(body, "announcement");
  const hasBalance = Object.hasOwn(body, "startingBalance");
  if (!hasAnnouncement && !hasBalance) fail("Choose a setting to update.");
  if (
    hasAnnouncement &&
    (typeof body.announcement !== "string" || body.announcement.length > 240)
  )
    fail("Announcement must be at most 240 characters.");
  if (
    hasBalance &&
    (!Number.isSafeInteger(body.startingBalance) || body.startingBalance! < 0)
  )
    fail(
      "Enter a non-negative starting coin amount with at most two decimal places.",
    );
  await management(event, "settings.update", async (actor) => {
    if (hasAnnouncement) {
      await run(
        "INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        "announcement",
        body.announcement!,
      );
      await writeAudit(actor.id, null, "Updated club announcement");
    }
    if (hasBalance) {
      await run(
        "INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        "startingBalance",
        String(body.startingBalance),
      );
      await writeAudit(
        actor.id,
        null,
        `Updated new player starting coins to ${body.startingBalance! / 100}`,
      );
    }
  });
  broadcast();
  return {
    ok: true,
  };
}, "settings.update");
