import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "../../server/database/index.ts";
import { postgresDatabase } from "../helpers/postgres.ts";

for (const backend of ["sqlite", "postgres"]) {
  test(
    `${backend}: recovery schema upgrades preserve accounts and are repeatable`,
    { skip: backend === "postgres" && !process.env.TEST_DATABASE_URL },
    async (t) => {
      let db: Database;
      const url =
        backend === "postgres"
          ? await postgresDatabase(t, () => db.close())
          : "";
      const directory = mkdtempSync(join(tmpdir(), "kara-recovery-schema-"));
      t.after(() => rmSync(directory, { recursive: true, force: true }));
      const options = { url, file: join(directory, "game.sqlite") };
      db = new Database(options);
      if (!url) t.after(() => db.close());
      await db.run(
        "INSERT INTO users(id,username,password,first_name,last_name,birthdate,email,balance) VALUES(1,'legacy','existing-hash','Old','User','1990-01-01','old@example.com',12345)",
      );
      await db.run("DROP TABLE password_recoveries");
      if (url) await db.run("DELETE FROM schema_migrations WHERE version=11");
      await db.close();
      db = new Database(options);
      await db.initialized();
      await db.run(
        "INSERT INTO password_recoveries(user_id,password,expires,sent) VALUES(1,'temporary-hash',2000,1000)",
      );
      assert.deepEqual(
        { ...(await db.get("SELECT password,balance FROM users WHERE id=1")) },
        { password: "existing-hash", balance: 12345 },
      );
      assert.equal(
        (await db.get<any>(
          "SELECT reset_token FROM password_recoveries WHERE user_id=1",
        ))!.reset_token,
        null,
      );
      await db.close();
      db = new Database(options);
      assert.equal(
        (await db.get<any>(
          "SELECT password FROM password_recoveries WHERE user_id=1",
        ))!.password,
        "temporary-hash",
      );
    },
  );
}
