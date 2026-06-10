import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import Database from "better-sqlite3";

export interface QueryCache {
  get(key: string): string | undefined;
  set(key: string, value: string): void;
}

export class InMemoryCache implements QueryCache {
  private entries = new Map<string, { value: string; fetchedAt: number }>();

  constructor(
    private readonly ttlSeconds: number,
    private readonly now: () => number = Date.now,
  ) {}

  get(key: string): string | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (entry.fetchedAt <= this.now() - this.ttlSeconds * 1000) {
      this.entries.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key: string, value: string): void {
    this.entries.set(key, { value, fetchedAt: this.now() });
  }
}

export class SqliteCache implements QueryCache {
  private readonly db: Database.Database;
  private readonly selectStmt: Database.Statement;
  private readonly upsertStmt: Database.Statement;
  private readonly pruneStmt: Database.Statement;

  constructor(
    dbPath: string,
    private readonly ttlSeconds: number,
    private readonly now: () => number = Date.now,
  ) {
    mkdirSync(dirname(dbPath), { recursive: true });
    this.db = new Database(dbPath);
    this.db.pragma("journal_mode = WAL");
    this.db.exec(
      `CREATE TABLE IF NOT EXISTS query_cache (
        key TEXT PRIMARY KEY,
        payload TEXT NOT NULL,
        fetched_at INTEGER NOT NULL
      )`,
    );
    this.selectStmt = this.db.prepare(
      "SELECT payload FROM query_cache WHERE key = ? AND fetched_at > ?",
    );
    this.upsertStmt = this.db.prepare(
      "INSERT OR REPLACE INTO query_cache (key, payload, fetched_at) VALUES (?, ?, ?)",
    );
    this.pruneStmt = this.db.prepare(
      "DELETE FROM query_cache WHERE fetched_at <= ?",
    );
  }

  private cutoff(): number {
    return this.now() - this.ttlSeconds * 1000;
  }

  get(key: string): string | undefined {
    const row = this.selectStmt.get(key, this.cutoff()) as
      | { payload: string }
      | undefined;
    return row?.payload;
  }

  set(key: string, value: string): void {
    this.upsertStmt.run(key, value, this.now());
    this.pruneStmt.run(this.cutoff());
  }

  close(): void {
    this.db.close();
  }
}
