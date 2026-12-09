import type { UserRecord } from "../../types/records";
import { all } from "../../utils/db";
import { defineApiHandler } from "../../utils/api";
import { safeUser } from "../../utils/user";
export default defineApiHandler(
  async () => ({
    staff: await Promise.all(
      (
        await all<UserRecord>(
          "SELECT * FROM users WHERE role='admin' ORDER BY first_name,last_name,id",
        )
      ).map(safeUser),
    ),
  }),
  "staff.view",
);
