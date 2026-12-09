import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { Database } from "../../server/database/index.ts";
import { postgresDatabase } from "../helpers/postgres.ts";

for (const backend of ["sqlite", "postgres"]) {
  test(
    `${backend}: atomic transactions, isolation, numeric types and uniqueness`,
    {
      skip: backend === "postgres" && !process.env.TEST_DATABASE_URL,
    },
    async (t) => {
      const dir = mkdtempSync(join(tmpdir(), "kara-db-"));
      t.after(() => rmSync(dir, { recursive: true, force: true }));
      let db: Database;
      const url =
        backend === "postgres"
          ? await postgresDatabase(t, async () => {
              await db?.close();
            })
          : undefined;
      db = new Database({ url, file: join(dir, "game.sqlite") });
      if (!url) t.after(() => db.close());
      await db.initialized();
      assert.equal(
        (await db.get<{ value: string }>(
          "SELECT '?' literal, ? value",
          "parameter",
        ))!.value,
        "parameter",
      );
      const user = (await db.get<{ id: number }>(
        "INSERT INTO users(username,password,first_name,last_name,birthdate,email) VALUES(?,?,?,?,?,?) RETURNING id",
        "Mixed",
        "hash",
        "First",
        "Last",
        "1990-01-01",
        "mixed@example.com",
      ))!;
      assert.equal(typeof user.id, "number");
      await assert.rejects(
        db.run(
          "INSERT INTO users(username,password,first_name,last_name,birthdate,email) VALUES(?,?,?,?,?,?)",
          "mixed",
          "hash",
          "First",
          "Last",
          "1990-01-01",
          "other@example.com",
        ),
      );
      const debits = await Promise.allSettled(
        [1, 2].map(() =>
          db.transaction(async () => {
            const row = (await db.getForUpdate<{ balance: number }>(
              "SELECT balance FROM users WHERE id=?",
              user.id,
            ))!;
            if (row.balance < 70000) throw new Error("Insufficient balance");
            await delay(10);
            await db.run(
              "UPDATE users SET balance=balance-? WHERE id=?",
              70000,
              user.id,
            );
          }),
        ),
      );
      assert.equal(
        debits.filter((result) => result.status === "fulfilled").length,
        1,
      );
      assert.equal(
        (await db.get<{ balance: number }>(
          "SELECT balance FROM users WHERE id=?",
          user.id,
        ))!.balance,
        30000,
      );
      let started!: () => void, release!: () => void;
      const entered = new Promise<void>((resolve) => {
        started = resolve;
      });
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const rolledBack = assert.rejects(
        db.transaction(async () => {
          await db.run("INSERT INTO settings VALUES(?,?)", "rolled-back", "no");
          started();
          await gate;
          throw new Error("Rollback");
        }),
        /Rollback/,
      );
      await entered;
      const outside = db.run(
        "INSERT INTO settings VALUES(?,?)",
        "outside",
        "yes",
      );
      await delay(10);
      release();
      await Promise.all([rolledBack, outside]);
      assert.equal(
        await db.get("SELECT value FROM settings WHERE key=?", "rolled-back"),
        undefined,
      );
      assert.deepEqual(
        {
          ...(await db.get(
            "SELECT value FROM settings WHERE key=?",
            "outside",
          )),
        },
        { value: "yes" },
      );
      assert.equal(
        (await db.get<{ n: number }>("SELECT COUNT(*) n FROM users"))!.n,
        1,
      );
    },
  );
}
