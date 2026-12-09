import pg from "pg";
import { randomUUID } from "node:crypto";
import type { TestContext } from "node:test";

export async function postgresDatabase(
  t: TestContext,
  close: () => Promise<void> = async () => {},
) {
  const url = new URL(process.env.TEST_DATABASE_URL!);
  const admin = new pg.Client({ connectionString: url.toString() });
  await admin.connect();
  const name = "kara_test_" + randomUUID().replaceAll("-", "");
  try {
    await admin.query(`CREATE DATABASE "${name}"`);
  } catch (error) {
    await admin.end();
    throw error;
  }
  url.pathname = "/" + name;
  t.after(async () => {
    try {
      await close();
      await admin.query(`DROP DATABASE "${name}" WITH (FORCE)`);
    } finally {
      await admin.end();
    }
  });
  return url.toString();
}
