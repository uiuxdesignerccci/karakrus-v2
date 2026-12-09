import { AsyncLocalStorage } from "node:async_hooks";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import pg, { type PoolClient } from "pg";
import { initializeSQLite } from "./sqlite.ts";
import { initializePostgres } from "./postgres.ts";

function safeNumber(value: string) {
  const number = Number(value);
  if (!Number.isSafeInteger(number))
    throw new Error("Database integer exceeds the supported safe range.");
  return number;
}

// Only replace parameter markers, never question marks inside quoted SQL text.
function postgresSQL(sql: string) {
  let index = 0;
  return sql.replace(/'([^']|'')*'|"([^"]|"")*"|\?/g, (part) =>
    part === "?" ? `$${++index}` : part,
  );
}

export class Database {
  readonly postgres: boolean;
  private pool?: pg.Pool;
  private sqlite?: DatabaseSync;
  private context = new AsyncLocalStorage<PoolClient | DatabaseSync>();
  private queue: Promise<unknown> = Promise.resolve();
  private ready: Promise<void>;

  constructor(options: { url?: string; file?: string }) {
    this.postgres = Boolean(options.url);
    if (options.url) {
      this.pool = new pg.Pool({
        connectionString: options.url,
        connectionTimeoutMillis: 10000,
        types: {
          getTypeParser(oid: number, format?: "text" | "binary") {
            if (format !== "binary" && (oid === 20 || oid === 1700))
              return safeNumber;
            return pg.types.getTypeParser(oid, format as "text");
          },
        },
      });
      this.pool.on("error", (error) =>
        console.error("PostgreSQL connection error:", error.message),
      );
      this.ready = this.initialize();
    } else {
      if (!options.file) throw new Error("SQLite requires a database file.");
      mkdirSync(dirname(options.file), { recursive: true });
      this.sqlite = new DatabaseSync(options.file);
      initializeSQLite(this.sqlite);
      this.ready = Promise.resolve();
    }
  }

  private async initialize() {
    const client = await this.pool!.connect();
    try {
      await initializePostgres(client);
    } finally {
      client.release();
    }
  }

  async initialized() {
    await this.ready;
  }

  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const result = this.queue.then(fn);
    this.queue = result.catch(() => {});
    return result;
  }

  private async query(sql: string, args: SQLInputValue[]) {
    await this.ready;
    const connection = this.context.getStore();
    if (this.pool) {
      const result = await (
        (connection as PoolClient | undefined) ?? this.pool
      ).query(postgresSQL(sql), args);
      return { rows: result.rows, changes: result.rowCount ?? 0 };
    }
    const execute = async () => {
      const statement = this.sqlite!.prepare(sql);
      if (statement.columns().length) {
        const rows = statement.all(...args);
        return { rows, changes: rows.length };
      }
      return { rows: [], changes: Number(statement.run(...args).changes) };
    };
    return connection ? execute() : this.exclusive(execute);
  }

  async get<T>(sql: string, ...args: SQLInputValue[]): Promise<T | undefined> {
    return (await this.query(sql, args)).rows[0] as T | undefined;
  }
  async all<T>(sql: string, ...args: SQLInputValue[]): Promise<T[]> {
    return (await this.query(sql, args)).rows as T[];
  }
  async run(sql: string, ...args: SQLInputValue[]) {
    return { changes: (await this.query(sql, args)).changes };
  }
  async getForUpdate<T>(
    sql: string,
    ...args: SQLInputValue[]
  ): Promise<T | undefined> {
    if (!this.context.getStore())
      throw new Error("Row locks require a transaction.");
    return this.get<T>(sql + (this.postgres ? " FOR UPDATE" : ""), ...args);
  }
  async transaction<T>(fn: () => Promise<T>): Promise<T> {
    await this.ready;
    if (this.context.getStore())
      throw new Error("Nested transactions are not supported.");
    const execute = async () => {
      const connection = this.pool ? await this.pool.connect() : this.sqlite!;
      const command = async (sql: string) => {
        if (this.pool) await (connection as PoolClient).query(sql);
        else (connection as DatabaseSync).exec(sql);
      };
      try {
        await command(this.pool ? "BEGIN" : "BEGIN IMMEDIATE");
        const result = await this.context.run(connection, fn);
        await command("COMMIT");
        return result;
      } catch (error) {
        await command("ROLLBACK");
        throw error;
      } finally {
        if (this.pool) (connection as PoolClient).release();
      }
    };
    return this.pool ? execute() : this.exclusive(execute);
  }
  async close() {
    await this.ready.catch(() => {});
    if (this.pool) await this.pool.end();
    else await this.exclusive(async () => this.sqlite!.close());
  }
}
