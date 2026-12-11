import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

/**
 * Skema D1 Fase 1 (fondasi & auth) sesuai kamus data PRD Bagian 8.
 * Konvensi: id teks UUID, cap waktu epoch milidetik UTC (integer),
 * uang bilangan bulat rupiah (belum ada kolom uang di fase ini).
 */

export const stores = sqliteTable("stores", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  timezone: text("timezone").notNull().default("Asia/Jakarta"),
  /** Batas diskon per transaksi yang boleh diberikan kasir tanpa persetujuan (FR-20). */
  cashierDiscountLimitIdr: integer("cashier_discount_limit_idr").notNull().default(5000),
  /** Kunci foto QRIS toko di R2, ditampilkan saat bayar QRIS manual (US-010). */
  qrisPhotoKey: text("qris_photo_key"),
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
    // Penjaga anti stok minus berupa trigger di migrasi 0002 (bukan CHECK,
    // supaya migrasi tidak me-rebuild tabel products yang dirujuk FK).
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

/** Skema Fase 4 (pelanggan & kasbon): FR-21..FR-23. Didefinisikan sebelum
 * sales karena sales.customer_id merujuk ke customers. */

export const customers = sqliteTable(
  "customers",
  {
    id: text("id").primaryKey(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id),
    name: text("name").notNull(),
    /** Nomor WhatsApp ternormalisasi format internasional (62...), opsional. */
    whatsapp: text("whatsapp"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
    /** Hapus-lembut; hanya boleh bila saldo kasbon nol. */
    deletedAt: integer("deleted_at"),
  },
  (t) => [index("customers_store_idx").on(t.storeId, t.deletedAt)],
);

export const kasbonEntries = sqliteTable(
  "kasbon_entries",
  {
    id: text("id").primaryKey(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id),
    customerId: text("customer_id")
      .notNull()
      .references(() => customers.id),
    /**
     * charge = kasbon baru dari penjualan, payment = pembayaran pelanggan,
     * void = pembalikan kasbon karena transaksi di-void (FR-26).
     * Saldo turunan: charge - payment - void, tidak pernah disimpan kolom.
     */
    kind: text("kind", { enum: ["charge", "payment", "void"] }).notNull(),
    amountIdr: integer("amount_idr").notNull(),
    /** Penjualan asal untuk charge/void; null untuk pembayaran. */
    saleId: text("sale_id"),
    /** Metode pembayaran kasbon (payment saja): cash/qris/transfer. */
    method: text("method", { enum: ["cash", "qris", "transfer"] }),
    /** Shift penerima kas tunai pembayaran kasbon, bila ada. */
    shiftId: text("shift_id"),
    note: text("note"),
    actorId: text("actor_id")
      .notNull()
      .references(() => users.id),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    index("kasbon_entries_customer_idx").on(t.customerId, t.createdAt),
    index("kasbon_entries_store_idx").on(t.storeId, t.createdAt),
    index("kasbon_entries_sale_idx").on(t.saleId),
  ],
);

export type Customer = typeof customers.$inferSelect;
export type KasbonEntry = typeof kasbonEntries.$inferSelect;
export type KasbonKind = KasbonEntry["kind"];

/** Skema Fase 3 (kasir & shift): shift, kas, penjualan, pembayaran (FR-12..FR-20). */

export const shifts = sqliteTable(
  "shifts",
  {
    id: text("id").primaryKey(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id),
    /** Akun yang membuka shift (kasir atau pemilik, matriks izin PRD). */
    cashierId: text("cashier_id")
      .notNull()
      .references(() => users.id),
    openingCashIdr: integer("opening_cash_idr").notNull(),
    /** Diisi saat tutup: modal + tunai penjualan + kas masuk - kas keluar. */
    expectedCashIdr: integer("expected_cash_idr"),
    countedCashIdr: integer("counted_cash_idr"),
    /** counted - expected; negatif = kas kurang. */
    varianceIdr: integer("variance_idr"),
    /** JSON hitung pecahan {denominasi: jumlah lembar/koin} saat tutup. */
    denominationsJson: text("denominations_json"),
    status: text("status", { enum: ["open", "closed"] })
      .notNull()
      .default("open"),
    openedAt: integer("opened_at").notNull(),
    closedAt: integer("closed_at"),
  },
  (t) => [
    // Satu shift terbuka per akun (FR-12), ditegakkan database.
    uniqueIndex("shifts_one_open_per_cashier")
      .on(t.cashierId)
      .where(sql`${t.status} = 'open'`),
    index("shifts_store_status_idx").on(t.storeId, t.status),
  ],
);

export const cashMovements = sqliteTable(
  "cash_movements",
  {
    id: text("id").primaryKey(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id),
    shiftId: text("shift_id")
      .notNull()
      .references(() => shifts.id),
    kind: text("kind", { enum: ["in", "out"] }).notNull(),
    amountIdr: integer("amount_idr").notNull(),
    /** Keterangan wajib (FR-13). */
    note: text("note").notNull(),
    actorId: text("actor_id")
      .notNull()
      .references(() => users.id),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("cash_movements_shift_idx").on(t.shiftId, t.createdAt)],
);

export const sales = sqliteTable(
  "sales",
  {
    id: text("id").primaryKey(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id),
    shiftId: text("shift_id")
      .notNull()
      .references(() => shifts.id),
    cashierId: text("cashier_id")
      .notNull()
      .references(() => users.id),
    /** Pelanggan kasbon (Fase 4); wajib bila ada pembayaran metode kasbon. */
    customerId: text("customer_id").references(() => customers.id),
    /** Idempoten: dibuat klien per percobaan checkout (FR-30 disiapkan). */
    clientTxnId: text("client_txn_id").notNull(),
    receiptNo: text("receipt_no").notNull(),
    /** Tanggal struk Asia/Jakarta YYYY-MM-DD, dasar penomoran harian. */
    receiptDate: text("receipt_date").notNull(),
    subtotalIdr: integer("subtotal_idr").notNull(),
    discountIdr: integer("discount_idr").notNull().default(0),
    totalIdr: integer("total_idr").notNull(),
    /** Penyetuju diskon di atas batas (akun pemilik); null bila dalam batas. */
    discountApprovedBy: text("discount_approved_by").references(() => users.id),
    status: text("status", { enum: ["completed", "void"] })
      .notNull()
      .default("completed"),
    /** Jejak void (FR-26): kapan, alasan wajib, pelaku, penyetuju pemilik. */
    voidedAt: integer("voided_at"),
    voidReason: text("void_reason"),
    voidedBy: text("voided_by").references(() => users.id),
    voidApprovedBy: text("void_approved_by").references(() => users.id),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("sales_store_client_txn_unique").on(t.storeId, t.clientTxnId),
    uniqueIndex("sales_store_receipt_unique").on(t.storeId, t.receiptNo),
    index("sales_store_created_idx").on(t.storeId, t.createdAt),
    index("sales_shift_idx").on(t.shiftId),
    index("sales_cashier_idx").on(t.cashierId, t.createdAt),
  ],
);

export const saleItems = sqliteTable(
  "sale_items",
  {
    id: text("id").primaryKey(),
    saleId: text("sale_id")
      .notNull()
      .references(() => sales.id),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id),
    productId: text("product_id")
      .notNull()
      .references(() => products.id),
    /** Snapshot nama/harga/modal saat transaksi (kamus data PRD). */
    productName: text("product_name").notNull(),
    qty: integer("qty").notNull(),
    priceIdr: integer("price_idr").notNull(),
    costIdr: integer("cost_idr").notNull().default(0),
    lineTotalIdr: integer("line_total_idr").notNull(),
  },
  (t) => [index("sale_items_sale_idx").on(t.saleId)],
);

export const payments = sqliteTable(
  "payments",
  {
    id: text("id").primaryKey(),
    saleId: text("sale_id")
      .notNull()
      .references(() => sales.id),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id),
    shiftId: text("shift_id")
      .notNull()
      .references(() => shifts.id),
    /** kasbon disiapkan di skema, ditolak layanan sampai Fase 4. */
    method: text("method", { enum: ["cash", "qris", "transfer", "kasbon"] }).notNull(),
    /** Bagian total yang dibayar metode ini; jumlah semua = total (FR-19). */
    amountIdr: integer("amount_idr").notNull(),
    /** Tunai: uang diterima dari pelanggan (>= amountIdr). */
    tenderedIdr: integer("tendered_idr"),
    changeIdr: integer("change_idr"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    index("payments_sale_idx").on(t.saleId),
    index("payments_shift_method_idx").on(t.shiftId, t.method),
  ],
);

/** Penomoran struk per toko per hari (Asia/Jakarta). */
export const receiptCounters = sqliteTable(
  "receipt_counters",
  {
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id),
    receiptDate: text("receipt_date").notNull(),
    lastSeq: integer("last_seq").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.storeId, t.receiptDate] })],
);

export type Shift = typeof shifts.$inferSelect;
export type CashMovement = typeof cashMovements.$inferSelect;
export type Sale = typeof sales.$inferSelect;
export type SaleItem = typeof saleItems.$inferSelect;
export type Payment = typeof payments.$inferSelect;
export type PaymentMethod = Payment["method"];
