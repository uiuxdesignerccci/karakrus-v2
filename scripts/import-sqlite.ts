import { importSQLite } from "../server/database/import-sqlite.ts";
const source = process.argv[2];
if (!source || process.argv.length !== 3 || !process.env.DATABASE_URL) {
  console.error(
    "Usage: DATABASE_URL=postgresql://... npm run db:import:sqlite -- /path/to/game.sqlite",
  );
  process.exitCode = 1;
} else {
  try {
    const counts = await importSQLite(source, process.env.DATABASE_URL);
    console.log("SQLite import committed. Rows per table:", counts);
  } catch (error) {
    // Avoid logging connection strings or row contents from database errors.
    console.error("SQLite import failed:", (error as Error).message);
    process.exitCode = 1;
  }
}
