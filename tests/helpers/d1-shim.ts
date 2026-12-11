import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { drizzle } from "drizzle-orm/d1";
import type { Db } from "@/lib/auth/service";

/**
 * Shim D1 minimal di atas node:sqlite untuk test integrasi lokal.
 * Mengimplementasikan permukaan yang dipakai driver drizzle-orm/d1:
 * prepare/bind/run/all/first/raw dan batch (transaksi SQLite).
 * Produksi memakai binding D1 asli dari Cloudflare.
 */
class ShimStatement {
  private params: unknown[] = [];
  constructor(
    private db: DatabaseSync,
    private sql: string,
  ) {}
  bind(...params: unknown[]) {
    const next = new ShimStatement(this.db, this.sql);
    next.params = params;
    return next;
  }
  private normalized() {
    return this.params.map((p) =>
      typeof p === "boolean" ? (p ? 1 : 0) : p === undefined ? null : p,
    ) as never[];
  }
  async run() {
    const info = this.db.prepare(this.sql).run(...this.normalized());
    return { success: true, meta: { changes: Number(info.changes) }, results: [] };
  }
  async all() {
    const results = this.db.prepare(this.sql).all(...this.normalized());
    return { success: true, meta: {}, results };
  }
  async first() {
    return this.db.prepare(this.sql).get(...this.normalized()) ?? null;
  }
  async raw() {
    // D1 raw() mengembalikan array per baris termasuk kolom bernama sama
    // (mis. store_id dari dua tabel join); setReturnArrays meniru itu.
    const stmt = this.db.prepare(this.sql);
    stmt.setReturnArrays(true);
    return stmt.all(...this.normalized());
  }
  /** Dipakai batch shim untuk menjalankan dalam satu transaksi. */
  execSync() {
    const stmt = this.db.prepare(this.sql);
    if (/^\s*(select|pragma)/i.test(this.sql)) {
      return { success: true, meta: {}, results: stmt.all(...this.normalized()) };
    }
    const info = stmt.run(...this.normalized());
    return { success: true, meta: { changes: Number(info.changes) }, results: [] };
  }
}

export function createTestDb(): Db {
  const sqlite = new DatabaseSync(":memory:");
  const dir = path.resolve(__dirname, "../../migrations");
  for (const file of readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    sqlite.exec(readFileSync(path.join(dir, file), "utf8"));
  }
  const d1 = {
    prepare: (sql: string) => new ShimStatement(sqlite, sql),
    batch: async (statements: ShimStatement[]) => {
      sqlite.exec("BEGIN");
      try {
        const results = statements.map((s) => s.execSync());
        sqlite.exec("COMMIT");
        return results;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  };
  return drizzle(d1 as unknown as D1Database) as Db;
}
