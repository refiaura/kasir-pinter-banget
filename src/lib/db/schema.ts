import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

/**
 * Skema D1 Fase 1 (fondasi & auth) sesuai kamus data PRD Bagian 8.
 * Konvensi: id teks UUID, cap waktu epoch milidetik UTC (integer),
 * uang bilangan bulat rupiah (belum ada kolom uang di fase ini).
 */

export const stores = sqliteTable("stores", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  timezone: text("timezone").notNull().default("Asia/Jakarta"),
  createdAt: integer("created_at").notNull(),
});

export const users = sqliteTable(
  "users",
  {
    id: text("id").primaryKey(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id),
    name: text("name").notNull(),
    /** Email pemilik atau username kasir, disimpan ternormalisasi huruf kecil. */
    emailOrUsername: text("email_or_username").notNull(),
    passwordHash: text("password_hash").notNull(),
    role: text("role", { enum: ["owner", "cashier"] }).notNull(),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    /** Rate limit login: hitungan gagal beruntun dan akhir masa kunci (epoch ms). */
    failedLoginCount: integer("failed_login_count").notNull().default(0),
    lockedUntil: integer("locked_until"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    // Identifier login unik global supaya login tidak ambigu antar toko.
    uniqueIndex("users_email_or_username_unique").on(t.emailOrUsername),
    index("users_store_id_idx").on(t.storeId),
  ],
);

export const sessions = sqliteTable(
  "sessions",
  {
    /** SHA-256 hex dari token sesi; token mentah hanya ada di cookie klien. */
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id),
    createdAt: integer("created_at").notNull(),
    expiresAt: integer("expires_at").notNull(),
    revokedAt: integer("revoked_at"),
  },
  (t) => [index("sessions_user_id_idx").on(t.userId)],
);

export const auditLogs = sqliteTable(
  "audit_logs",
  {
    id: text("id").primaryKey(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id),
    actorId: text("actor_id"),
    action: text("action").notNull(),
    /** JSON ringkas, tidak pernah memuat password/token (FR-34). */
    detail: text("detail"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("audit_logs_store_created_idx").on(t.storeId, t.createdAt)],
);

export type Store = typeof stores.$inferSelect;
export type User = typeof users.$inferSelect;
export type Session = typeof sessions.$inferSelect;
export type Role = User["role"];
