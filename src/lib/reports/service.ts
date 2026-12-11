import { and, asc, desc, eq, gte, lt, sql } from "drizzle-orm";
import { AuthError, type Db, type SessionUser } from "@/lib/auth/service";
import { payments, saleItems, sales, users, type PaymentMethod } from "@/lib/db/schema";
import { jakartaDate } from "@/lib/pos/service";

/**
 * Laporan pemilik Fase 4 (US-015; FR-24). Hanya pemilik (403 kasir di
 * server). Batas hari Asia/Jakarta, cap waktu tersimpan UTC. Transaksi
 * void tidak dihitung omzet. Angka berasal dari tabel sales/payments/
 * sale_items yang sama dengan riwayat, jadi cocok pada rentang yang sama.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
/** Asia/Jakarta = UTC+7 tetap, tanpa DST. */
const JAKARTA_OFFSET_MS = 7 * 60 * 60 * 1000;

export interface DateRange {
  /** YYYY-MM-DD inklusif, zona Asia/Jakarta. */
  from: string;
  to: string;
  fromMs: number;
  /** Eksklusif: awal hari sesudah `to` di Jakarta. */
  toMs: number;
}

function parseJakartaDay(value: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? "");
  if (!match) return null;
  const [, y, m, d] = match;
  const utc = Date.UTC(Number(y), Number(m) - 1, Number(d));
  // Tolak tanggal mustahil (mis. 2026-02-31) yang digeser Date.UTC.
  const check = new Date(utc);
  if (
    check.getUTCFullYear() !== Number(y) ||
    check.getUTCMonth() !== Number(m) - 1 ||
    check.getUTCDate() !== Number(d)
  )
    return null;
  return utc - JAKARTA_OFFSET_MS;
}

export function jakartaRange(from: string, to: string): DateRange {
  const fromMs = parseJakartaDay(from);
  const toStartMs = parseJakartaDay(to);
  if (fromMs === null || toStartMs === null)
    throw new AuthError(422, "Rentang tanggal tidak valid. Pakai format YYYY-MM-DD.", undefined, {
      from: "Tanggal mulai tidak valid.",
    });
  if (toStartMs < fromMs)
    throw new AuthError(422, "Tanggal akhir tidak boleh sebelum tanggal mulai.", undefined, {
      to: "Tanggal akhir sebelum tanggal mulai.",
    });
  if (toStartMs - fromMs > 366 * DAY_MS)
    throw new AuthError(422, "Rentang laporan maksimal satu tahun.", undefined, {
      to: "Rentang terlalu panjang (maksimal satu tahun).",
    });
  return { from, to, fromMs, toMs: toStartMs + DAY_MS };
}

/** Daftar tanggal Jakarta YYYY-MM-DD dari from sampai to inklusif. */
export function jakartaDays(from: string, to: string): string[] {
  const range = jakartaRange(from, to);
  const days: string[] = [];
  for (let ms = range.fromMs; ms < range.toMs; ms += DAY_MS) days.push(jakartaDate(ms));
  return days;
}

function requireOwner(user: SessionUser) {
  if (user.role !== "owner")
    throw new AuthError(
      403,
      "Laporan hanya untuk pemilik. Kasir bisa melihat riwayat transaksinya sendiri.",
    );
}

export interface ReportSummary {
  from: string;
  to: string;
  omzetIdr: number;
  salesCount: number;
  discountIdr: number;
  voidCount: number;
  voidIdr: number;
  byMethod: { method: PaymentMethod; amountIdr: number; count: number }[];
  topProducts: { productId: string; productName: string; qty: number; omzetIdr: number }[];
  byCashier: { cashierId: string; cashierName: string; salesCount: number; omzetIdr: number }[];
  daily: { date: string; omzetIdr: number; salesCount: number }[];
}

export async function getReport(
  db: Db,
  user: SessionUser,
  input: { from: string; to: string },
): Promise<ReportSummary> {
  requireOwner(user);
  const range = jakartaRange(input.from, input.to);
  const inRange = and(
    eq(sales.storeId, user.storeId),
    gte(sales.createdAt, range.fromMs),
    lt(sales.createdAt, range.toMs),
  );
  const completed = and(inRange, eq(sales.status, "completed"));

  const [summaryRows, voidRows, methodRows, productRows, cashierRows, dailyRows] =
    await Promise.all([
      db
        .select({
          count: sql<number>`count(*)`,
          omzet: sql<number>`coalesce(sum(${sales.totalIdr}), 0)`,
          discount: sql<number>`coalesce(sum(${sales.discountIdr}), 0)`,
        })
        .from(sales)
        .where(completed),
      db
        .select({
          count: sql<number>`count(*)`,
          omzet: sql<number>`coalesce(sum(${sales.totalIdr}), 0)`,
        })
        .from(sales)
        .where(and(inRange, eq(sales.status, "void"))),
      db
        .select({
          method: payments.method,
          amount: sql<number>`coalesce(sum(${payments.amountIdr}), 0)`,
          count: sql<number>`count(*)`,
        })
        .from(payments)
        .innerJoin(sales, eq(sales.id, payments.saleId))
        .where(completed)
        .groupBy(payments.method),
      db
        .select({
          productId: saleItems.productId,
          productName: sql<string>`max(${saleItems.productName})`,
          qty: sql<number>`coalesce(sum(${saleItems.qty}), 0)`,
          omzet: sql<number>`coalesce(sum(${saleItems.lineTotalIdr}), 0)`,
        })
        .from(saleItems)
        .innerJoin(sales, eq(sales.id, saleItems.saleId))
        .where(completed)
        .groupBy(saleItems.productId)
        .orderBy(desc(sql`sum(${saleItems.qty})`))
        .limit(10),
      db
        .select({
          cashierId: sales.cashierId,
          cashierName: users.name,
          count: sql<number>`count(*)`,
          omzet: sql<number>`coalesce(sum(${sales.totalIdr}), 0)`,
        })
        .from(sales)
        .leftJoin(users, eq(users.id, sales.cashierId))
        .where(completed)
        .groupBy(sales.cashierId)
        .orderBy(desc(sql`sum(${sales.totalIdr})`)),
      db
        .select({
          date: sales.receiptDate,
          count: sql<number>`count(*)`,
          omzet: sql<number>`coalesce(sum(${sales.totalIdr}), 0)`,
        })
        .from(sales)
        .where(completed)
        .groupBy(sales.receiptDate)
        .orderBy(asc(sales.receiptDate)),
    ]);

  const dailyByDate = new Map(dailyRows.map((r) => [r.date, r]));
  const methodOrder: PaymentMethod[] = ["cash", "qris", "transfer", "kasbon"];
  return {
    from: range.from,
    to: range.to,
    omzetIdr: Number(summaryRows[0]?.omzet ?? 0),
    salesCount: Number(summaryRows[0]?.count ?? 0),
    discountIdr: Number(summaryRows[0]?.discount ?? 0),
    voidCount: Number(voidRows[0]?.count ?? 0),
    voidIdr: Number(voidRows[0]?.omzet ?? 0),
    byMethod: methodOrder.map((method) => {
      const row = methodRows.find((r) => r.method === method);
      return {
        method,
        amountIdr: Number(row?.amount ?? 0),
        count: Number(row?.count ?? 0),
      };
    }),
    topProducts: productRows.map((r) => ({
      productId: r.productId,
      productName: r.productName,
      qty: Number(r.qty ?? 0),
      omzetIdr: Number(r.omzet ?? 0),
    })),
    byCashier: cashierRows.map((r) => ({
      cashierId: r.cashierId,
      cashierName: r.cashierName ?? "",
      salesCount: Number(r.count ?? 0),
      omzetIdr: Number(r.omzet ?? 0),
    })),
    // Hari kosong tampil nol, bukan hilang (US-015).
    daily: jakartaDays(range.from, range.to).map((date) => {
      const row = dailyByDate.get(date);
      return {
        date,
        omzetIdr: Number(row?.omzet ?? 0),
        salesCount: Number(row?.count ?? 0),
      };
    }),
  };
}

export interface DashboardSummary {
  today: string;
  todayOmzetIdr: number;
  todaySalesCount: number;
  last7Days: { date: string; omzetIdr: number; salesCount: number }[];
}

/** Omzet hari ini + grafik 7 hari untuk dashboard pemilik (FR-24). */
export async function getDashboardSummary(
  db: Db,
  user: SessionUser,
  now = Date.now(),
): Promise<DashboardSummary> {
  requireOwner(user);
  const today = jakartaDate(now);
  const from = jakartaDate(now - 6 * DAY_MS);
  const report = await getReport(db, user, { from, to: today });
  const todayRow = report.daily.find((d) => d.date === today);
  return {
    today,
    todayOmzetIdr: todayRow?.omzetIdr ?? 0,
    todaySalesCount: todayRow?.salesCount ?? 0,
    last7Days: report.daily,
  };
}

/** Rentang default laporan/riwayat: N hari terakhir sampai hari ini (Jakarta). */
export function defaultJakartaRange(days: number, now = Date.now()): { from: string; to: string } {
  return {
    from: jakartaDate(now - (days - 1) * DAY_MS),
    to: jakartaDate(now),
  };
}
