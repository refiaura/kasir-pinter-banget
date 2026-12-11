import { and, asc, desc, eq, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import {
  AuthError,
  LOCK_MS,
  MAX_FAILED_LOGINS,
  type Db,
  type SessionUser,
} from "@/lib/auth/service";
import { verifyPassword } from "@/lib/auth/password";
import {
  auditLogs,
  cashMovements,
  customers,
  kasbonEntries,
  payments,
  products,
  saleItems,
  sales,
  shifts,
  stockMovements,
  stores,
  users,
  type PaymentMethod,
  type Shift,
} from "@/lib/db/schema";
import { photoUrlFor } from "@/lib/catalog/service";

/**
 * Layanan kasir Fase 3 (US-007..US-011, US-013; FR-12..FR-20).
 * Aturan tetap: store_id & peran dari sesi (FR-6), uang integer rupiah
 * (FR-35), total dihitung ulang server (FR-17), stok berkurang tepat
 * sekali dalam satu batch D1 (FR-16), idempoten client_txn_id.
 * Fase 4 menambah kasbon (FR-21), riwayat tersaring (FR-25), dan void
 * penuh (FR-26) di file yang sama supaya batch penjualan/void satu tempat.
 */

function audit(
  db: Db,
  storeId: string,
  actorId: string,
  action: string,
  detail: Record<string, unknown> | null,
  now: number,
) {
  return db.insert(auditLogs).values({
    id: crypto.randomUUID(),
    storeId,
    actorId,
    action,
    detail: detail ? JSON.stringify(detail) : null,
    createdAt: now,
  });
}

function validationError(fields: Record<string, string>): AuthError {
  const first = Object.values(fields)[0] ?? "Data tidak valid.";
  return new AuthError(422, first, undefined, fields);
}

function isInt(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value);
}

/** Tanggal Asia/Jakarta (YYYY-MM-DD) dari epoch ms, untuk nomor struk. */
export function jakartaDate(now: number): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(now));
}

/* --------------------------- Pengaturan toko --------------------------- */

export interface StoreSettings {
  cashierDiscountLimitIdr: number;
  qrisPhotoKey: string | null;
  qrisPhotoUrl: string | null;
}

export async function getStoreSettings(db: Db, user: SessionUser): Promise<StoreSettings> {
  const rows = await db
    .select({
      limit: stores.cashierDiscountLimitIdr,
      qrisPhotoKey: stores.qrisPhotoKey,
    })
    .from(stores)
    .where(eq(stores.id, user.storeId))
    .limit(1);
  const row = rows[0];
  if (!row) throw new AuthError(404, "Toko tidak ditemukan.");
  return {
    cashierDiscountLimitIdr: row.limit,
    qrisPhotoKey: row.qrisPhotoKey,
    qrisPhotoUrl: photoUrlFor(row.qrisPhotoKey),
  };
}

/** Pemilik mengatur batas diskon kasir (FR-20) dan foto QRIS toko (US-010). */
export async function updateStoreSettings(
  db: Db,
  owner: SessionUser,
  input: { cashierDiscountLimitIdr?: number; qrisPhotoKey?: string | null },
  now = Date.now(),
): Promise<StoreSettings> {
  const fields: Record<string, string> = {};
  const patch: { cashierDiscountLimitIdr?: number; qrisPhotoKey?: string | null } = {};
  if (input.cashierDiscountLimitIdr !== undefined) {
    if (!isInt(input.cashierDiscountLimitIdr) || input.cashierDiscountLimitIdr < 0)
      fields.cashierDiscountLimitIdr =
        "Batas diskon kasir harus bilangan bulat rupiah, tidak boleh negatif.";
    else patch.cashierDiscountLimitIdr = input.cashierDiscountLimitIdr;
  }
  if (input.qrisPhotoKey !== undefined) {
    if (input.qrisPhotoKey && !input.qrisPhotoKey.startsWith(`stores/${owner.storeId}/`))
      fields.qrisPhotoKey = "Foto QRIS tidak ditemukan untuk toko ini.";
    else patch.qrisPhotoKey = input.qrisPhotoKey;
  }
  if (Object.keys(fields).length > 0) throw validationError(fields);
  if (Object.keys(patch).length === 0) return getStoreSettings(db, owner);
  await db.batch([
    db.update(stores).set(patch).where(eq(stores.id, owner.storeId)),
    audit(db, owner.storeId, owner.id, "settings.update", { ...patch }, now),
  ]);
  return getStoreSettings(db, owner);
}

/* -------------------------------- Shift -------------------------------- */

export interface PublicShift {
  id: string;
  cashierId: string;
  cashierName: string;
  openingCashIdr: number;
  expectedCashIdr: number;
  countedCashIdr: number | null;
  varianceIdr: number | null;
  denominations: Record<string, number> | null;
  status: "open" | "closed";
  openedAt: number;
  closedAt: number | null;
  salesCount: number;
  salesTotalIdr: number;
  cashSalesIdr: number;
  cashInIdr: number;
  cashOutIdr: number;
}

async function shiftSummary(db: Db, shift: Shift): Promise<PublicShift> {
  const [cashierRows, saleRows, paymentRows, movementRows] = await Promise.all([
    db.select({ name: users.name }).from(users).where(eq(users.id, shift.cashierId)).limit(1),
    db
      .select({
        count: sql<number>`count(*)`,
        total: sql<number>`coalesce(sum(${sales.totalIdr}), 0)`,
      })
      .from(sales)
      .where(and(eq(sales.shiftId, shift.id), eq(sales.status, "completed"))),
    db
      .select({ total: sql<number>`coalesce(sum(${payments.amountIdr}), 0)` })
      .from(payments)
      .innerJoin(sales, eq(sales.id, payments.saleId))
      .where(
        and(
          eq(payments.shiftId, shift.id),
          eq(payments.method, "cash"),
          eq(sales.status, "completed"),
        ),
      ),
    db
      .select({ kind: cashMovements.kind, amountIdr: cashMovements.amountIdr })
      .from(cashMovements)
      .where(eq(cashMovements.shiftId, shift.id)),
  ]);
  const cashSalesIdr = Number(paymentRows[0]?.total ?? 0);
  const cashInIdr = movementRows
    .filter((m) => m.kind === "in")
    .reduce((sum, m) => sum + m.amountIdr, 0);
  const cashOutIdr = movementRows
    .filter((m) => m.kind === "out")
    .reduce((sum, m) => sum + m.amountIdr, 0);
  const expectedCashIdr = shift.openingCashIdr + cashSalesIdr + cashInIdr - cashOutIdr;
  return {
    id: shift.id,
    cashierId: shift.cashierId,
    cashierName: cashierRows[0]?.name ?? "",
    openingCashIdr: shift.openingCashIdr,
    expectedCashIdr: shift.expectedCashIdr ?? expectedCashIdr,
    countedCashIdr: shift.countedCashIdr,
    varianceIdr: shift.varianceIdr,
    denominations: shift.denominationsJson
      ? (JSON.parse(shift.denominationsJson) as Record<string, number>)
      : null,
    status: shift.status,
    openedAt: shift.openedAt,
    closedAt: shift.closedAt,
    salesCount: Number(saleRows[0]?.count ?? 0),
    salesTotalIdr: Number(saleRows[0]?.total ?? 0),
    cashSalesIdr,
    cashInIdr,
    cashOutIdr,
  };
}

async function findOpenShift(db: Db, user: SessionUser): Promise<Shift | null> {
  const rows = await db
    .select()
    .from(shifts)
    .where(
      and(
        eq(shifts.storeId, user.storeId),
        eq(shifts.cashierId, user.id),
        eq(shifts.status, "open"),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

export async function getCurrentShift(db: Db, user: SessionUser): Promise<PublicShift | null> {
  const shift = await findOpenShift(db, user);
  return shift ? shiftSummary(db, shift) : null;
}

/** US-007 / FR-12: buka shift dengan modal awal; satu shift terbuka per akun. */
export async function openShift(
  db: Db,
  user: SessionUser,
  input: { openingCashIdr: number },
  now = Date.now(),
): Promise<PublicShift> {
  if (!isInt(input.openingCashIdr) || input.openingCashIdr < 0)
    throw validationError({
      openingCashIdr: "Modal awal harus bilangan bulat rupiah, tidak boleh negatif.",
    });
  const existing = await findOpenShift(db, user);
  if (existing)
    throw new AuthError(
      409,
      "Shift kamu masih terbuka. Tutup shift itu dulu sebelum membuka yang baru.",
    );
  const id = crypto.randomUUID();
  try {
    await db.batch([
      db.insert(shifts).values({
        id,
        storeId: user.storeId,
        cashierId: user.id,
        openingCashIdr: input.openingCashIdr,
        expectedCashIdr: null,
        countedCashIdr: null,
        varianceIdr: null,
        denominationsJson: null,
        status: "open",
        openedAt: now,
        closedAt: null,
      }),
      audit(
        db,
        user.storeId,
        user.id,
        "shifts.open",
        { shiftId: id, openingCashIdr: input.openingCashIdr },
        now,
      ),
    ]);
  } catch (error) {
    // Indeks unik parsial menangkap balapan dua permintaan buka bersamaan.
    if (await findOpenShift(db, user))
      throw new AuthError(
        409,
        "Shift kamu masih terbuka. Tutup shift itu dulu sebelum membuka yang baru.",
      );
    throw error;
  }
  const shift = await findOpenShift(db, user);
  if (!shift) throw new AuthError(500, "Shift gagal dibuka. Coba lagi.");
  return shiftSummary(db, shift);
}

export interface PublicCashMovement {
  id: string;
  shiftId: string;
  kind: "in" | "out";
  amountIdr: number;
  note: string;
  createdAt: number;
}

/** FR-13: kas masuk/keluar di tengah shift sendiri, keterangan wajib. */
export async function recordCashMovement(
  db: Db,
  user: SessionUser,
  input: { kind: "in" | "out"; amountIdr: number; note: string },
  now = Date.now(),
): Promise<{ movement: PublicCashMovement; shift: PublicShift }> {
  const shift = await findOpenShift(db, user);
  if (!shift)
    throw new AuthError(409, "Belum ada shift terbuka. Buka shift dulu sebelum mencatat kas.");
  const fields: Record<string, string> = {};
  if (input.kind !== "in" && input.kind !== "out") fields.kind = "Jenis kas tidak dikenal.";
  if (!isInt(input.amountIdr) || input.amountIdr <= 0)
    fields.amountIdr = "Jumlah kas harus bilangan bulat rupiah lebih dari nol.";
  const note = (input.note ?? "").trim();
  if (!note) fields.note = "Keterangan kas masuk/keluar wajib diisi.";
  if (Object.keys(fields).length > 0) throw validationError(fields);

  const id = crypto.randomUUID();
  await db.batch([
    db.insert(cashMovements).values({
      id,
      storeId: user.storeId,
      shiftId: shift.id,
      kind: input.kind,
      amountIdr: input.amountIdr,
      note,
      actorId: user.id,
      createdAt: now,
    }),
    audit(
      db,
      user.storeId,
      user.id,
      input.kind === "in" ? "shifts.cash_in" : "shifts.cash_out",
      { shiftId: shift.id, amountIdr: input.amountIdr, note },
      now,
    ),
  ]);
  return {
    movement: {
      id,
      shiftId: shift.id,
      kind: input.kind,
      amountIdr: input.amountIdr,
      note,
      createdAt: now,
    },
    shift: await shiftSummary(db, shift),
  };
}

export const DENOMINATIONS = [100000, 50000, 20000, 10000, 5000, 2000, 1000, 500, 200, 100];

/** US-013 / FR-14: tutup shift dengan hitung pecahan; selisih tersimpan. */
export async function closeShift(
  db: Db,
  user: SessionUser,
  input: { denominations: Record<string, number> },
  now = Date.now(),
): Promise<PublicShift> {
  const shift = await findOpenShift(db, user);
  if (!shift) throw new AuthError(409, "Tidak ada shift terbuka untuk ditutup. Buka shift dulu.");
  const fields: Record<string, string> = {};
  const denominations: Record<string, number> = {};
  let countedCashIdr = 0;
  for (const [key, count] of Object.entries(input.denominations ?? {})) {
    const denom = Number(key);
    if (!DENOMINATIONS.includes(denom)) {
      fields.denominations = `Pecahan Rp${key} tidak dikenal.`;
      continue;
    }
    if (!isInt(count) || count < 0) {
      fields.denominations = "Jumlah lembar/koin harus bilangan bulat, tidak boleh negatif.";
      continue;
    }
    if (count > 0) denominations[String(denom)] = count;
    countedCashIdr += denom * count;
  }
  if (Object.keys(fields).length > 0) throw validationError(fields);

  const summary = await shiftSummary(db, shift);
  const expectedCashIdr = summary.expectedCashIdr;
  const varianceIdr = countedCashIdr - expectedCashIdr;
  await db.batch([
    db
      .update(shifts)
      .set({
        status: "closed",
        expectedCashIdr,
        countedCashIdr,
        varianceIdr,
        denominationsJson: JSON.stringify(denominations),
        closedAt: now,
      })
      .where(and(eq(shifts.id, shift.id), eq(shifts.status, "open"))),
    audit(
      db,
      user.storeId,
      user.id,
      "shifts.close",
      { shiftId: shift.id, expectedCashIdr, countedCashIdr, varianceIdr },
      now,
    ),
  ]);
  const rows = await db.select().from(shifts).where(eq(shifts.id, shift.id)).limit(1);
  if (!rows[0] || rows[0].status !== "closed") throw new AuthError(409, "Shift sudah tertutup.");
  return shiftSummary(db, rows[0]);
}

/* ------------------------------ Penjualan ------------------------------ */

export interface SaleItemInput {
  productId: string;
  qty: number;
}

export interface PaymentInput {
  method: PaymentMethod;
  amountIdr: number;
  tenderedIdr?: number | null;
}

export interface CreateSaleInput {
  clientTxnId: string;
  items: SaleItemInput[];
  discountIdr?: number;
  clientTotalIdr: number;
  payments: PaymentInput[];
  /** Pelanggan kasbon (Fase 4); wajib bila ada pembayaran metode kasbon. */
  customerId?: string | null;
  /** Persetujuan diskon di atas batas: kredensial akun pemilik (tanpa PIN). */
  approval?: { identifier: string; password: string } | null;
}

export interface PublicSaleItem {
  productId: string;
  productName: string;
  qty: number;
  priceIdr: number;
  lineTotalIdr: number;
}

export interface PublicPayment {
  method: PaymentMethod;
  amountIdr: number;
  tenderedIdr: number | null;
  changeIdr: number | null;
}

export interface PublicSale {
  id: string;
  receiptNo: string;
  storeName: string;
  cashierId: string;
  cashierName: string;
  customerId: string | null;
  customerName: string | null;
  shiftId: string;
  subtotalIdr: number;
  discountIdr: number;
  discountApprovedByName: string | null;
  totalIdr: number;
  changeIdr: number;
  status: "completed" | "void";
  voidedAt: number | null;
  voidReason: string | null;
  voidedByName: string | null;
  voidApprovedByName: string | null;
  items: PublicSaleItem[];
  payments: PublicPayment[];
  createdAt: number;
  /** true bila client_txn_id sudah pernah tercatat (idempoten). */
  duplicate: boolean;
}

async function saleDetail(
  db: Db,
  storeId: string,
  saleId: string,
  duplicate: boolean,
): Promise<PublicSale> {
  const saleRows = await db
    .select()
    .from(sales)
    .where(and(eq(sales.id, saleId), eq(sales.storeId, storeId)))
    .limit(1);
  const sale = saleRows[0];
  if (!sale) throw new AuthError(404, "Transaksi tidak ditemukan di toko ini.");
  const nameOf = (userId: string | null) =>
    userId
      ? db.select({ name: users.name }).from(users).where(eq(users.id, userId)).limit(1)
      : Promise.resolve([] as { name: string }[]);
  const [
    itemRows,
    paymentRows,
    storeRows,
    cashierRows,
    approverRows,
    customerRows,
    voiderRows,
    voidApproverRows,
  ] = await Promise.all([
    db.select().from(saleItems).where(eq(saleItems.saleId, sale.id)).orderBy(asc(saleItems.id)),
    db.select().from(payments).where(eq(payments.saleId, sale.id)).orderBy(asc(payments.id)),
    db.select({ name: stores.name }).from(stores).where(eq(stores.id, storeId)).limit(1),
    db.select({ name: users.name }).from(users).where(eq(users.id, sale.cashierId)).limit(1),
    nameOf(sale.discountApprovedBy),
    sale.customerId
      ? db
          .select({ name: customers.name })
          .from(customers)
          .where(eq(customers.id, sale.customerId))
          .limit(1)
      : Promise.resolve([] as { name: string }[]),
    nameOf(sale.voidedBy),
    nameOf(sale.voidApprovedBy),
  ]);
  return {
    id: sale.id,
    receiptNo: sale.receiptNo,
    storeName: storeRows[0]?.name ?? "",
    cashierId: sale.cashierId,
    cashierName: cashierRows[0]?.name ?? "",
    customerId: sale.customerId,
    customerName: customerRows[0]?.name ?? null,
    shiftId: sale.shiftId,
    subtotalIdr: sale.subtotalIdr,
    discountIdr: sale.discountIdr,
    discountApprovedByName: approverRows[0]?.name ?? null,
    totalIdr: sale.totalIdr,
    changeIdr: paymentRows.reduce((sum, p) => sum + (p.changeIdr ?? 0), 0),
    status: sale.status,
    voidedAt: sale.voidedAt,
    voidReason: sale.voidReason,
    voidedByName: voiderRows[0]?.name ?? null,
    voidApprovedByName: voidApproverRows[0]?.name ?? null,
    items: itemRows.map((i) => ({
      productId: i.productId,
      productName: i.productName,
      qty: i.qty,
      priceIdr: i.priceIdr,
      lineTotalIdr: i.lineTotalIdr,
    })),
    payments: paymentRows.map((p) => ({
      method: p.method,
      amountIdr: p.amountIdr,
      tenderedIdr: p.tenderedIdr,
      changeIdr: p.changeIdr,
    })),
    createdAt: sale.createdAt,
    duplicate,
  };
}

async function findSaleByClientTxn(
  db: Db,
  storeId: string,
  clientTxnId: string,
): Promise<PublicSale | null> {
  const rows = await db
    .select({ id: sales.id })
    .from(sales)
    .where(and(eq(sales.storeId, storeId), eq(sales.clientTxnId, clientTxnId)))
    .limit(1);
  return rows[0] ? saleDetail(db, storeId, rows[0].id, true) : null;
}

/**
 * Verifikasi persetujuan diskon pemilik (FR-20, keputusan D-13):
 * pemilik memasukkan password akunnya di layar kasir. Password hanya
 * diverifikasi, tidak disimpan/dilog; percobaan gagal memakai rate limit
 * akun pemilik yang sama seperti login supaya tidak bisa ditebak.
 */
export async function verifyOwnerApproval(
  db: Db,
  user: SessionUser,
  approval: { identifier: string; password: string } | null | undefined,
  now: number,
  purpose: "discount" | "void" = "discount",
): Promise<string> {
  const identifier = (approval?.identifier ?? "").trim().toLowerCase();
  const password = approval?.password ?? "";
  if (!identifier || !password)
    throw new AuthError(
      403,
      purpose === "void"
        ? "Void oleh kasir butuh persetujuan pemilik. Minta pemilik menyetujui dengan akunnya."
        : "Diskon ini di atas batas izin kasir. Minta pemilik menyetujui dengan akunnya.",
    );
  const rows = await db
    .select()
    .from(users)
    .where(
      and(
        eq(users.storeId, user.storeId),
        eq(users.emailOrUsername, identifier),
        eq(users.role, "owner"),
      ),
    )
    .limit(1);
  const owner = rows[0];
  const generic = new AuthError(403, "Persetujuan pemilik tidak valid. Periksa akun pemilik.");
  if (!owner) throw generic;
  if (owner.lockedUntil && owner.lockedUntil > now)
    throw new AuthError(
      429,
      "Akun pemilik terkunci sementara karena terlalu banyak percobaan gagal.",
      Math.ceil((owner.lockedUntil - now) / 1000),
    );
  const ok = owner.isActive && (await verifyPassword(password, owner.passwordHash));
  if (!ok) {
    const failed = owner.failedLoginCount + 1;
    const lockedUntil = failed >= MAX_FAILED_LOGINS ? now + LOCK_MS : null;
    await db.batch([
      db
        .update(users)
        .set({ failedLoginCount: lockedUntil ? 0 : failed, lockedUntil, updatedAt: now })
        .where(eq(users.id, owner.id)),
      audit(
        db,
        user.storeId,
        user.id,
        `sales.${purpose}_approval_failed`,
        { ownerId: owner.id },
        now,
      ),
    ]);
    if (lockedUntil)
      throw new AuthError(
        429,
        "Akun pemilik terkunci sementara karena terlalu banyak percobaan gagal.",
        Math.ceil(LOCK_MS / 1000),
      );
    throw generic;
  }
  if (owner.failedLoginCount > 0)
    await db
      .update(users)
      .set({ failedLoginCount: 0, lockedUntil: null, updatedAt: now })
      .where(eq(users.id, owner.id));
  return owner.id;
}

/** Nomor struk berikutnya per toko per hari Jakarta; upsert atomik satu statement. */
async function nextReceiptNo(db: Db, storeId: string, now: number): Promise<string> {
  const date = jakartaDate(now);
  const rows = await db.all<{ last_seq: number }>(sql`
    INSERT INTO receipt_counters (store_id, receipt_date, last_seq)
    VALUES (${storeId}, ${date}, 1)
    ON CONFLICT (store_id, receipt_date)
    DO UPDATE SET last_seq = last_seq + 1
    RETURNING last_seq
  `);
  const seq = Number(rows[0]?.last_seq ?? 1);
  return `INV-${date.replaceAll("-", "")}-${String(seq).padStart(4, "0")}`;
}

/**
 * US-009..US-011 / FR-15..FR-20: buat penjualan atomik.
 * Seluruh penulisan (sale, items, payments, pengurangan stok, mutasi stok,
 * audit) satu batch D1: gagal di tengah = semua batal. Stok dikurangi
 * kondisional (stock >= qty) dan CHECK stock >= 0 menjaga balapan paralel.
 */
export async function createSale(
  db: Db,
  user: SessionUser,
  input: CreateSaleInput,
  now = Date.now(),
): Promise<PublicSale> {
  const clientTxnId = (input.clientTxnId ?? "").trim();
  if (clientTxnId.length < 8 || clientTxnId.length > 64)
    throw validationError({ clientTxnId: "client_txn_id tidak valid." });

  // Idempoten: percobaan yang sama mengembalikan transaksi yang sudah ada.
  const existing = await findSaleByClientTxn(db, user.storeId, clientTxnId);
  if (existing) return existing;

  const shift = await findOpenShift(db, user);
  if (!shift)
    throw new AuthError(409, "Belum ada shift terbuka. Buka shift dulu sebelum bertransaksi.");

  // Gabung item produk yang sama, validasi jumlah.
  const qtyByProduct = new Map<string, number>();
  for (const item of input.items ?? []) {
    if (!item.productId || !isInt(item.qty) || item.qty <= 0)
      throw validationError({ items: "Jumlah item harus bilangan bulat lebih dari nol." });
    qtyByProduct.set(item.productId, (qtyByProduct.get(item.productId) ?? 0) + item.qty);
  }
  if (qtyByProduct.size === 0) throw validationError({ items: "Keranjang masih kosong." });
  if (qtyByProduct.size > 100) throw validationError({ items: "Item terlalu banyak." });

  const productRows = await db
    .select()
    .from(products)
    .where(
      and(
        eq(products.storeId, user.storeId),
        isNull(products.deletedAt),
        inArray(products.id, [...qtyByProduct.keys()]),
      ),
    );
  const productById = new Map(productRows.map((p) => [p.id, p]));
  const lines = [...qtyByProduct.entries()].map(([productId, qty]) => {
    const product = productById.get(productId);
    if (!product)
      throw new AuthError(404, "Ada produk yang tidak ditemukan di toko ini. Muat ulang katalog.");
    if (qty > product.stock)
      throw new AuthError(
        409,
        `Stok ${product.name} tidak cukup (tersedia ${product.stock}, diminta ${qty}).`,
      );
    return { product, qty, lineTotalIdr: product.priceIdr * qty };
  });

  const subtotalIdr = lines.reduce((sum, l) => sum + l.lineTotalIdr, 0);
  const discountIdr = input.discountIdr ?? 0;
  if (!isInt(discountIdr) || discountIdr < 0)
    throw validationError({ discountIdr: "Diskon tidak boleh negatif." });
  if (discountIdr > subtotalIdr)
    throw validationError({ discountIdr: "Diskon tidak boleh melebihi subtotal." });
  const totalIdr = subtotalIdr - discountIdr;
  if (!isInt(input.clientTotalIdr) || input.clientTotalIdr !== totalIdr)
    throw new AuthError(
      422,
      `Total tidak cocok dengan harga tersimpan (server: Rp${totalIdr.toLocaleString("id-ID")}). Muat ulang katalog lalu coba lagi.`,
    );

  // Diskon di atas batas kasir butuh persetujuan pemilik (FR-20).
  let discountApprovedBy: string | null = null;
  if (discountIdr > 0) {
    if (user.role === "owner") {
      discountApprovedBy = user.id;
    } else {
      const settings = await getStoreSettings(db, user);
      if (discountIdr > settings.cashierDiscountLimitIdr)
        discountApprovedBy = await verifyOwnerApproval(db, user, input.approval, now);
    }
  }

  // Pembayaran: gabung per metode, jumlah harus persis total (FR-19).
  const paymentByMethod = new Map<PaymentMethod, { amountIdr: number; tenderedIdr: number }>();
  for (const payment of input.payments ?? []) {
    if (!["cash", "qris", "transfer", "kasbon"].includes(payment.method))
      throw validationError({ payments: "Metode pembayaran tidak dikenal." });
    if (!isInt(payment.amountIdr) || payment.amountIdr < 0)
      throw validationError({ payments: "Jumlah pembayaran tidak boleh negatif." });
    const tendered = payment.tenderedIdr ?? null;
    if (tendered !== null && (!isInt(tendered) || tendered < 0))
      throw validationError({ payments: "Uang diterima tidak boleh negatif." });
    const merged = paymentByMethod.get(payment.method) ?? { amountIdr: 0, tenderedIdr: 0 };
    merged.amountIdr += payment.amountIdr;
    merged.tenderedIdr += tendered ?? 0;
    paymentByMethod.set(payment.method, merged);
  }
  const paidIdr = [...paymentByMethod.values()].reduce((sum, p) => sum + p.amountIdr, 0);
  if (paidIdr !== totalIdr) {
    const diff = totalIdr - paidIdr;
    throw new AuthError(
      422,
      diff > 0
        ? `Pembayaran kurang Rp${diff.toLocaleString("id-ID")} dari total.`
        : `Pembayaran lebih Rp${(-diff).toLocaleString("id-ID")} dari total.`,
    );
  }
  const paymentRows = [...paymentByMethod.entries()]
    .filter(([, p]) => p.amountIdr > 0 || totalIdr === 0)
    .map(([method, p]) => {
      if (method !== "cash")
        return { method, amountIdr: p.amountIdr, tenderedIdr: null, changeIdr: null };
      const tenderedIdr = p.tenderedIdr > 0 ? p.tenderedIdr : p.amountIdr;
      if (tenderedIdr < p.amountIdr)
        throw new AuthError(
          422,
          `Uang tunai diterima kurang Rp${(p.amountIdr - tenderedIdr).toLocaleString("id-ID")}.`,
        );
      return {
        method,
        amountIdr: p.amountIdr,
        tenderedIdr,
        changeIdr: tenderedIdr - p.amountIdr,
      };
    })
    .filter((p) => p.amountIdr > 0);

  // Kasbon wajib pelanggan terdaftar toko ini (FR-21); split kasbon +
  // metode lain diizinkan, bagian kasbon menjadi saldo pelanggan (D-15).
  const kasbonIdr = paymentRows
    .filter((p) => p.method === "kasbon")
    .reduce((sum, p) => sum + p.amountIdr, 0);
  let customerId: string | null = null;
  if (input.customerId || kasbonIdr > 0) {
    if (!input.customerId)
      throw new AuthError(
        422,
        "Penjualan kasbon wajib memilih pelanggan terdaftar. Pilih pelanggan dulu, atau tambahkan di menu Pelanggan.",
        undefined,
        { customerId: "Pilih pelanggan untuk kasbon." },
      );
    const customerRows = await db
      .select({ id: customers.id })
      .from(customers)
      .where(
        and(
          eq(customers.id, input.customerId),
          eq(customers.storeId, user.storeId),
          isNull(customers.deletedAt),
        ),
      )
      .limit(1);
    if (!customerRows[0])
      throw new AuthError(404, "Pelanggan tidak ditemukan di toko ini.", undefined, {
        customerId: "Pelanggan tidak ditemukan di toko ini.",
      });
    customerId = customerRows[0].id;
  }

  const saleId = crypto.randomUUID();
  const receiptNo = await nextReceiptNo(db, user.storeId, now);
  const statements: unknown[] = [
    db.insert(sales).values({
      id: saleId,
      storeId: user.storeId,
      shiftId: shift.id,
      cashierId: user.id,
      customerId,
      clientTxnId,
      receiptNo,
      receiptDate: jakartaDate(now),
      subtotalIdr,
      discountIdr,
      totalIdr,
      discountApprovedBy,
      status: "completed",
      createdAt: now,
    }),
  ];
  for (const line of lines) {
    statements.push(
      db.insert(saleItems).values({
        id: crypto.randomUUID(),
        saleId,
        storeId: user.storeId,
        productId: line.product.id,
        productName: line.product.name,
        qty: line.qty,
        priceIdr: line.product.priceIdr,
        costIdr: line.product.costIdr,
        lineTotalIdr: line.lineTotalIdr,
      }),
      // Pengurangan stok tanpa syarat di SQL: CHECK stock>=0 membatalkan
      // seluruh batch bila balapan paralel membuat stok negatif, jadi
      // penjualan yang kalah balapan tidak tercatat sama sekali.
      db
        .update(products)
        .set({ stock: sql`${products.stock} - ${line.qty}`, updatedAt: now })
        .where(and(eq(products.id, line.product.id), eq(products.storeId, user.storeId))),
      // stock_after dibaca dari baris produk sesudah pengurangan di atas
      // (statement batch berjalan berurutan), jadi akurat walau paralel.
      db.insert(stockMovements).values({
        id: crypto.randomUUID(),
        storeId: user.storeId,
        productId: line.product.id,
        kind: "sale",
        qtyDelta: -line.qty,
        stockAfter: sql`(select stock from products where id = ${line.product.id})`,
        costIdr: line.product.costIdr,
        reason: `Penjualan ${receiptNo}`,
        actorId: user.id,
        createdAt: now,
      }),
    );
  }
  for (const payment of paymentRows) {
    statements.push(
      db.insert(payments).values({
        id: crypto.randomUUID(),
        saleId,
        storeId: user.storeId,
        shiftId: shift.id,
        method: payment.method,
        amountIdr: payment.amountIdr,
        tenderedIdr: payment.tenderedIdr,
        changeIdr: payment.changeIdr,
        createdAt: now,
      }),
    );
  }
  if (kasbonIdr > 0 && customerId) {
    statements.push(
      db.insert(kasbonEntries).values({
        id: crypto.randomUUID(),
        storeId: user.storeId,
        customerId,
        kind: "charge",
        amountIdr: kasbonIdr,
        saleId,
        method: null,
        shiftId: shift.id,
        note: `Kasbon penjualan ${receiptNo}`,
        actorId: user.id,
        createdAt: now,
      }),
    );
  }
  statements.push(
    audit(
      db,
      user.storeId,
      user.id,
      "sales.create",
      {
        saleId,
        receiptNo,
        totalIdr,
        discountIdr,
        ...(discountApprovedBy ? { discountApprovedBy } : {}),
        methods: paymentRows.map((p) => p.method),
        ...(customerId ? { customerId, kasbonIdr } : {}),
      },
      now,
    ),
  );

  try {
    await db.batch(statements as never);
  } catch (error) {
    // Balapan idempoten: transaksi yang sama sudah tercatat pihak lain.
    const duplicate = await findSaleByClientTxn(db, user.storeId, clientTxnId);
    if (duplicate) return duplicate;
    // CHECK stok / pengurangan kondisional kalah balapan stok.
    const fresh = await db
      .select({ id: products.id, name: products.name, stock: products.stock })
      .from(products)
      .where(
        and(eq(products.storeId, user.storeId), inArray(products.id, [...qtyByProduct.keys()])),
      );
    const short = lines.find((l) => {
      const row = fresh.find((f) => f.id === l.product.id);
      return !row || row.stock < l.qty;
    });
    if (short)
      throw new AuthError(
        409,
        `Stok ${short.product.name} tidak cukup untuk transaksi ini. Muat ulang katalog.`,
      );
    throw error;
  }
  return saleDetail(db, user.storeId, saleId, false);
}

export interface ListSalesOptions {
  limit?: number;
  offset?: number;
  /** Batas epoch ms inklusif/eksklusif (dari rentang tanggal Jakarta). */
  fromMs?: number;
  toMs?: number;
  /** Pemilik boleh menyaring kasir; kasir selalu hanya milik sendiri. */
  cashierId?: string;
  method?: PaymentMethod;
  status?: "completed" | "void";
}

/** Riwayat transaksi tersaring (FR-25): pemilik semua, kasir milik sendiri. */
export async function listSales(
  db: Db,
  user: SessionUser,
  options: ListSalesOptions = {},
): Promise<PublicSale[]> {
  const limit = Math.min(100, Math.max(1, options.limit ?? 20));
  const offset = Math.max(0, options.offset ?? 0);
  const conditions = [eq(sales.storeId, user.storeId)];
  if (user.role !== "owner") conditions.push(eq(sales.cashierId, user.id));
  else if (options.cashierId) conditions.push(eq(sales.cashierId, options.cashierId));
  if (options.fromMs !== undefined) conditions.push(gte(sales.createdAt, options.fromMs));
  if (options.toMs !== undefined) conditions.push(lt(sales.createdAt, options.toMs));
  if (options.status) conditions.push(eq(sales.status, options.status));
  if (options.method)
    conditions.push(
      sql`exists (select 1 from payments where payments.sale_id = ${sales.id} and payments.method = ${options.method})`,
    );
  const rows = await db
    .select({ id: sales.id })
    .from(sales)
    .where(and(...conditions))
    .orderBy(desc(sales.createdAt), desc(sales.id))
    .limit(limit)
    .offset(offset);
  return Promise.all(rows.map((r) => saleDetail(db, user.storeId, r.id, false)));
}

export async function getSale(db: Db, user: SessionUser, saleId: string): Promise<PublicSale> {
  const sale = await saleDetail(db, user.storeId, saleId, false);
  const rows = await db
    .select({ cashierId: sales.cashierId })
    .from(sales)
    .where(and(eq(sales.id, saleId), eq(sales.storeId, user.storeId)))
    .limit(1);
  if (user.role !== "owner" && rows[0]?.cashierId !== user.id)
    throw new AuthError(404, "Transaksi tidak ditemukan di toko ini.");
  return sale;
}

/* --------------------------------- Void --------------------------------- */

export interface VoidSaleInput {
  reason: string;
  /** Persetujuan pemilik untuk pengajuan kasir (mekanisme D-13, tanpa PIN). */
  approval?: { identifier: string; password: string } | null;
}

/**
 * US-016 / FR-26: void penuh transaksi. Pemilik langsung; kasir mengajukan
 * dengan persetujuan pemilik (D-13) dan hanya transaksi miliknya sendiri.
 * Mengembalikan stok (mutasi kind void), membalik kasbon, menyesuaikan kas
 * shift terbuka, audit log dengan alasan + penyetuju. Sudah void -> 409.
 *
 * Kas: bila shift asal masih terbuka, kas diharapkan turun otomatis karena
 * ringkasan shift hanya menghitung penjualan completed. Bila shift asal
 * sudah tutup (angkanya beku), uang tunai yang dikembalikan dicatat sebagai
 * kas keluar di shift terbuka pelaku void bila ada; bila tidak ada, hanya
 * audit yang mencatat dan pemilik mengeluarkan uang di luar shift (D-15).
 */
export async function voidSale(
  db: Db,
  user: SessionUser,
  saleId: string,
  input: VoidSaleInput,
  now = Date.now(),
): Promise<PublicSale> {
  const reason = (input.reason ?? "").trim();
  if (!reason) throw validationError({ reason: "Alasan void wajib diisi." });

  const saleRows = await db
    .select()
    .from(sales)
    .where(and(eq(sales.id, saleId), eq(sales.storeId, user.storeId)))
    .limit(1);
  const sale = saleRows[0];
  if (!sale || (user.role !== "owner" && sale.cashierId !== user.id))
    throw new AuthError(404, "Transaksi tidak ditemukan di toko ini.");
  if (sale.status === "void")
    throw new AuthError(409, `Transaksi ${sale.receiptNo} sudah di-void sebelumnya.`);

  const approvedBy =
    user.role === "owner"
      ? user.id
      : await verifyOwnerApproval(db, user, input.approval, now, "void");

  const [itemRows, paymentRows, shiftRows, chargeRows] = await Promise.all([
    db.select().from(saleItems).where(eq(saleItems.saleId, sale.id)),
    db.select().from(payments).where(eq(payments.saleId, sale.id)),
    db.select().from(shifts).where(eq(shifts.id, sale.shiftId)).limit(1),
    db
      .select()
      .from(kasbonEntries)
      .where(and(eq(kasbonEntries.saleId, sale.id), eq(kasbonEntries.kind, "charge"))),
  ]);
  const kasbonCharge = chargeRows.reduce((sum, e) => sum + e.amountIdr, 0);
  if (kasbonCharge > 0 && sale.customerId) {
    const balanceRows = await db
      .select({
        balance: sql<number>`coalesce(sum(case when ${kasbonEntries.kind} = 'charge' then ${kasbonEntries.amountIdr} else -${kasbonEntries.amountIdr} end), 0)`,
      })
      .from(kasbonEntries)
      .where(
        and(eq(kasbonEntries.storeId, user.storeId), eq(kasbonEntries.customerId, sale.customerId)),
      );
    const balance = Number(balanceRows[0]?.balance ?? 0);
    if (balance < kasbonCharge)
      throw new AuthError(
        409,
        "Kasbon transaksi ini sudah dibayar sebagian, jadi void penuh akan membuat saldo negatif. Selesaikan pengembalian pembayaran secara manual dulu (refund sebagian di luar lingkup).",
      );
  }

  const cashIdr = paymentRows
    .filter((p) => p.method === "cash")
    .reduce((sum, p) => sum + p.amountIdr, 0);
  const originShift = shiftRows[0] ?? null;
  let cashAdjustmentShiftId: string | null = null;
  if (cashIdr > 0 && originShift?.status === "closed") {
    const actorShift = await findOpenShift(db, user);
    if (actorShift) cashAdjustmentShiftId = actorShift.id;
  }

  // Klaim void dulu secara atomik: balapan void dobel, yang kalah tidak
  // mengembalikan stok dua kali. Gagal sesudah klaim -> status dipulihkan.
  const claimed = await db
    .update(sales)
    .set({
      status: "void",
      voidedAt: now,
      voidReason: reason,
      voidedBy: user.id,
      voidApprovedBy: approvedBy,
    })
    .where(and(eq(sales.id, sale.id), eq(sales.status, "completed")))
    .returning({ id: sales.id });
  if (claimed.length === 0)
    throw new AuthError(409, `Transaksi ${sale.receiptNo} sudah di-void sebelumnya.`);

  const statements: unknown[] = [];
  for (const item of itemRows) {
    statements.push(
      db
        .update(products)
        .set({ stock: sql`${products.stock} + ${item.qty}`, updatedAt: now })
        .where(and(eq(products.id, item.productId), eq(products.storeId, user.storeId))),
      db.insert(stockMovements).values({
        id: crypto.randomUUID(),
        storeId: user.storeId,
        productId: item.productId,
        kind: "void",
        qtyDelta: item.qty,
        stockAfter: sql`(select stock from products where id = ${item.productId})`,
        costIdr: item.costIdr,
        reason: `Void ${sale.receiptNo}: ${reason}`,
        actorId: user.id,
        createdAt: now,
      }),
    );
  }
  if (kasbonCharge > 0 && sale.customerId) {
    statements.push(
      db.insert(kasbonEntries).values({
        id: crypto.randomUUID(),
        storeId: user.storeId,
        customerId: sale.customerId,
        kind: "void",
        amountIdr: kasbonCharge,
        saleId: sale.id,
        method: null,
        shiftId: sale.shiftId,
        note: `Void ${sale.receiptNo}: ${reason}`,
        actorId: user.id,
        createdAt: now,
      }),
    );
  }
  if (cashAdjustmentShiftId && cashIdr > 0) {
    statements.push(
      db.insert(cashMovements).values({
        id: crypto.randomUUID(),
        storeId: user.storeId,
        shiftId: cashAdjustmentShiftId,
        kind: "out",
        amountIdr: cashIdr,
        note: `Void ${sale.receiptNo} (shift asal sudah tutup): ${reason}`,
        actorId: user.id,
        createdAt: now,
      }),
    );
  }
  statements.push(
    audit(
      db,
      user.storeId,
      user.id,
      "sales.void",
      {
        saleId: sale.id,
        receiptNo: sale.receiptNo,
        totalIdr: sale.totalIdr,
        reason,
        approvedBy,
        kasbonReversedIdr: kasbonCharge,
        cashIdr,
        originShiftStatus: originShift?.status ?? null,
        cashAdjustmentShiftId,
      },
      now,
    ),
  );
  try {
    await db.batch(statements as never);
  } catch (error) {
    await db
      .update(sales)
      .set({
        status: "completed",
        voidedAt: null,
        voidReason: null,
        voidedBy: null,
        voidApprovedBy: null,
      })
      .where(eq(sales.id, sale.id));
    throw error;
  }
  return saleDetail(db, user.storeId, sale.id, false);
}
