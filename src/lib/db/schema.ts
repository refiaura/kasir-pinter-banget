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

/** Skema Fase 2 (produk & stok): kategori, produk, mutasi stok (FR-7..FR-11). */

export const categories = sqliteTable(
  "categories",
  {
    id: text("id").primaryKey(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id),
    name: text("name").notNull(),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
    /** Hapus-lembut: kategori terhapus tidak tampil, produknya tetap utuh. */
    deletedAt: integer("deleted_at"),
  },
  (t) => [index("categories_store_idx").on(t.storeId, t.deletedAt)],
);

export const products = sqliteTable(
  "products",
  {
    id: text("id").primaryKey(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id),
    categoryId: text("category_id").references(() => categories.id),
    name: text("name").notNull(),
    /** Nama ternormalisasi (huruf kecil, tanpa tanda baca) untuk pencarian. */
    nameNormalized: text("name_normalized").notNull(),
    /** Uang bilangan bulat rupiah (FR-35). */
    priceIdr: integer("price_idr").notNull(),
    costIdr: integer("cost_idr").notNull().default(0),
    stock: integer("stock").notNull().default(0),
    /** Ambang stok menipis (FR-10): stok <= ambang ditandai menipis. */
    lowStockThreshold: integer("low_stock_threshold").notNull().default(5),
    barcode: text("barcode"),
    /** Kunci objek foto di R2 (bucket PHOTOS), null bila tanpa foto. */
    photoKey: text("photo_key"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
    /** Hapus-lembut (FR-7): tidak tampil di katalog, riwayat tetap utuh. */
    deletedAt: integer("deleted_at"),
  },
  (t) => [
    index("products_store_idx").on(t.storeId, t.deletedAt),
    index("products_store_category_idx").on(t.storeId, t.categoryId),
    index("products_store_barcode_idx").on(t.storeId, t.barcode),
  ],
);

export const stockMovements = sqliteTable(
  "stock_movements",
  {
    id: text("id").primaryKey(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id),
    productId: text("product_id")
      .notNull()
      .references(() => products.id),
    /**
     * Jenis mutasi (FR-9). Fase 2 memakai purchase & adjustment;
     * sale & void disiapkan untuk fase kasir/void berikutnya.
     */
    kind: text("kind", { enum: ["purchase", "adjustment", "sale", "void"] }).notNull(),
    qtyDelta: integer("qty_delta").notNull(),
    /** Stok produk sesudah mutasi ini, untuk penelusuran riwayat. */
    stockAfter: integer("stock_after").notNull(),
    /** Harga modal per unit saat pembelian (acuan laba), bila ada. */
    costIdr: integer("cost_idr"),
    /** Wajib untuk adjustment (FR-9), opsional untuk purchase. */
    reason: text("reason"),
    actorId: text("actor_id")
      .notNull()
      .references(() => users.id),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    index("stock_movements_product_idx").on(t.productId, t.createdAt),
    index("stock_movements_store_idx").on(t.storeId, t.createdAt),
  ],
);

export type Category = typeof categories.$inferSelect;
export type Product = typeof products.$inferSelect;
export type StockMovement = typeof stockMovements.$inferSelect;
export type StockMovementKind = StockMovement["kind"];
