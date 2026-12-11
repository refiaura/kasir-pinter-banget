import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { AuthError, type Db, type SessionUser } from "@/lib/auth/service";
import {
  auditLogs,
  cashMovements,
  customers,
  kasbonEntries,
  sales,
  shifts,
  users,
  type Customer,
  type KasbonKind,
} from "@/lib/db/schema";

/**
 * Layanan pelanggan & kasbon Fase 4 (US-012, US-014; FR-21..FR-23).
 * Saldo kasbon selalu turunan entri (charge - payment - void), tidak ada
 * kolom saldo yang bisa drift (keputusan D-15). store_id dari sesi (FR-6),
 * uang integer rupiah (FR-35).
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

const rupiah = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0,
});

/**
 * Normalisasi nomor WhatsApp Indonesia ke format internasional 62...:
 * "0812-3456" -> "628123456", "+62 812..." -> "62812...", "812..." -> "62812...".
 * Kosong -> null. Tidak masuk akal -> null dengan penanda tidak valid.
 */
export function normalizeWhatsapp(input: string | null | undefined): {
  value: string | null;
  valid: boolean;
} {
  const raw = (input ?? "").trim();
  if (!raw) return { value: null, valid: true };
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("0")) digits = `62${digits.slice(1)}`;
  else if (digits.startsWith("8")) digits = `62${digits}`;
  if (!/^628\d{7,12}$/.test(digits)) return { value: null, valid: false };
  return { value: digits, valid: true };
}

/** Tautan pengingat kasbon WhatsApp dengan pesan terisi (FR-23). */
export function kasbonReminderUrl(input: {
  whatsapp: string | null;
  customerName: string;
  balanceIdr: number;
  storeName: string;
}): string | null {
  if (!input.whatsapp || input.balanceIdr <= 0) return null;
  const text = [
    `Halo ${input.customerName}, ini pengingat dari ${input.storeName}.`,
    `Saldo kasbon Anda saat ini ${rupiah.format(input.balanceIdr)}.`,
    "Mohon dibayar saat sempat, terima kasih!",
  ].join("\n");
  return `https://wa.me/${input.whatsapp}?text=${encodeURIComponent(text)}`;
}

export interface PublicCustomer {
  id: string;
  name: string;
  whatsapp: string | null;
  /** Saldo kasbon beredar (turunan entri), rupiah. */
  balanceIdr: number;
  reminderUrl: string | null;
  createdAt: number;
}

export interface PublicKasbonEntry {
  id: string;
  kind: KasbonKind;
  amountIdr: number;
  saleId: string | null;
  receiptNo: string | null;
  method: "cash" | "qris" | "transfer" | null;
  note: string | null;
  actorName: string;
  createdAt: number;
}

export interface CustomerDetail extends PublicCustomer {
  entries: PublicKasbonEntry[];
}

/** Saldo kasbon satu pelanggan: charge - payment - void. */
export async function kasbonBalance(db: Db, storeId: string, customerId: string): Promise<number> {
  const rows = await db
    .select({
      balance: sql<number>`coalesce(sum(case when ${kasbonEntries.kind} = 'charge' then ${kasbonEntries.amountIdr} else -${kasbonEntries.amountIdr} end), 0)`,
    })
    .from(kasbonEntries)
    .where(and(eq(kasbonEntries.storeId, storeId), eq(kasbonEntries.customerId, customerId)));
  return Number(rows[0]?.balance ?? 0);
}

async function findCustomer(db: Db, user: SessionUser, id: string): Promise<Customer> {
  const rows = await db
    .select()
    .from(customers)
    .where(
      and(eq(customers.id, id), eq(customers.storeId, user.storeId), isNull(customers.deletedAt)),
    )
    .limit(1);
  if (!rows[0]) throw new AuthError(404, "Pelanggan tidak ditemukan di toko ini.");
  return rows[0];
}

function toPublic(user: SessionUser, customer: Customer, balanceIdr: number): PublicCustomer {
  return {
    id: customer.id,
    name: customer.name,
    whatsapp: customer.whatsapp,
    balanceIdr,
    reminderUrl: kasbonReminderUrl({
      whatsapp: customer.whatsapp,
      customerName: customer.name,
      balanceIdr,
      storeName: user.storeName,
    }),
    createdAt: customer.createdAt,
  };
}

/** Daftar pelanggan toko + saldo kasbon; saring nama/nomor, atau hanya bersaldo. */
export async function listCustomers(
  db: Db,
  user: SessionUser,
  options: { q?: string; onlyWithBalance?: boolean } = {},
): Promise<PublicCustomer[]> {
  const rows = await db
    .select({
      customer: customers,
      balance: sql<number>`coalesce(sum(case when ${kasbonEntries.kind} = 'charge' then ${kasbonEntries.amountIdr} else -${kasbonEntries.amountIdr} end), 0)`,
    })
    .from(customers)
    .leftJoin(kasbonEntries, eq(kasbonEntries.customerId, customers.id))
    .where(and(eq(customers.storeId, user.storeId), isNull(customers.deletedAt)))
    .groupBy(customers.id)
    .orderBy(customers.name);
  const q = (options.q ?? "").trim().toLowerCase();
  return rows
    .map((r) => toPublic(user, r.customer, Number(r.balance ?? 0)))
    .filter((c) => !options.onlyWithBalance || c.balanceIdr > 0)
    .filter(
      (c) =>
        !q || c.name.toLowerCase().includes(q) || (c.whatsapp ?? "").includes(q.replace(/\D/g, "")),
    );
}

export async function getCustomer(db: Db, user: SessionUser, id: string): Promise<CustomerDetail> {
  const customer = await findCustomer(db, user, id);
  const [balanceIdr, entryRows] = await Promise.all([
    kasbonBalance(db, user.storeId, id),
    db
      .select({
        entry: kasbonEntries,
        actorName: users.name,
        receiptNo: sales.receiptNo,
      })
      .from(kasbonEntries)
      .leftJoin(users, eq(users.id, kasbonEntries.actorId))
      .leftJoin(sales, eq(sales.id, kasbonEntries.saleId))
      .where(and(eq(kasbonEntries.storeId, user.storeId), eq(kasbonEntries.customerId, id)))
      .orderBy(desc(kasbonEntries.createdAt), desc(kasbonEntries.id)),
  ]);
  return {
    ...toPublic(user, customer, balanceIdr),
    entries: entryRows.map((r) => ({
      id: r.entry.id,
      kind: r.entry.kind,
      amountIdr: r.entry.amountIdr,
      saleId: r.entry.saleId,
      receiptNo: r.receiptNo,
      method: r.entry.method,
      note: r.entry.note,
      actorName: r.actorName ?? "",
      createdAt: r.entry.createdAt,
    })),
  };
}

function validateCustomerInput(input: { name: string; whatsapp?: string | null }) {
  const fields: Record<string, string> = {};
  const name = (input.name ?? "").trim();
  if (!name) fields.name = "Nama pelanggan wajib diisi.";
  if (name.length > 100) fields.name = "Nama pelanggan terlalu panjang.";
  const whatsapp = normalizeWhatsapp(input.whatsapp);
  if (!whatsapp.valid) fields.whatsapp = "Nomor WhatsApp tidak valid. Contoh: 081234567890.";
  if (Object.keys(fields).length > 0) throw validationError(fields);
  return { name, whatsapp: whatsapp.value };
}

/** Tambah pelanggan; pemilik dan kasir boleh (matriks izin US-014). */
export async function createCustomer(
  db: Db,
  user: SessionUser,
  input: { name: string; whatsapp?: string | null },
  now = Date.now(),
): Promise<PublicCustomer> {
  const { name, whatsapp } = validateCustomerInput(input);
  const id = crypto.randomUUID();
  await db.batch([
    db.insert(customers).values({
      id,
      storeId: user.storeId,
      name,
      whatsapp,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }),
    audit(db, user.storeId, user.id, "customers.create", { customerId: id, name }, now),
  ]);
  return toPublic(user, await findCustomer(db, user, id), 0);
}

export async function updateCustomer(
  db: Db,
  user: SessionUser,
  id: string,
  input: { name: string; whatsapp?: string | null },
  now = Date.now(),
): Promise<PublicCustomer> {
  await findCustomer(db, user, id);
  const { name, whatsapp } = validateCustomerInput(input);
  await db.batch([
    db
      .update(customers)
      .set({ name, whatsapp, updatedAt: now })
      .where(and(eq(customers.id, id), eq(customers.storeId, user.storeId))),
    audit(db, user.storeId, user.id, "customers.update", { customerId: id, name }, now),
  ]);
  const balanceIdr = await kasbonBalance(db, user.storeId, id);
  return toPublic(user, await findCustomer(db, user, id), balanceIdr);
}

/** Hapus-lembut; ditolak selama saldo kasbon masih ada supaya utang tak hilang. */
export async function deleteCustomer(
  db: Db,
  user: SessionUser,
  id: string,
  now = Date.now(),
): Promise<void> {
  const customer = await findCustomer(db, user, id);
  const balanceIdr = await kasbonBalance(db, user.storeId, id);
  if (balanceIdr > 0)
    throw new AuthError(
      409,
      `${customer.name} masih punya saldo kasbon ${rupiah.format(balanceIdr)}. Lunasi dulu sebelum menghapus pelanggan.`,
    );
  await db.batch([
    db
      .update(customers)
      .set({ deletedAt: now, updatedAt: now })
      .where(and(eq(customers.id, id), eq(customers.storeId, user.storeId))),
    audit(db, user.storeId, user.id, "customers.delete", { customerId: id }, now),
  ]);
}

export type KasbonPayMethod = "cash" | "qris" | "transfer";

/**
 * US-014 / FR-22: terima pembayaran kasbon, sebagian boleh, melebihi saldo
 * ditolak. Pembayaran tunai wajib shift terbuka pelaku dan masuk kas shift
 * itu (kas masuk), supaya hitungan tutup shift cocok dengan laci (D-15).
 */
export async function payKasbon(
  db: Db,
  user: SessionUser,
  customerId: string,
  input: { amountIdr: number; method: KasbonPayMethod; note?: string | null },
  now = Date.now(),
): Promise<CustomerDetail> {
  const customer = await findCustomer(db, user, customerId);
  const fields: Record<string, string> = {};
  if (!Number.isInteger(input.amountIdr) || input.amountIdr <= 0)
    fields.amountIdr = "Jumlah pembayaran harus bilangan bulat rupiah lebih dari nol.";
  if (!["cash", "qris", "transfer"].includes(input.method))
    fields.method = "Metode pembayaran kasbon tidak dikenal.";
  if (Object.keys(fields).length > 0) throw validationError(fields);

  const balanceIdr = await kasbonBalance(db, user.storeId, customerId);
  if (balanceIdr <= 0) throw new AuthError(422, `${customer.name} tidak punya saldo kasbon.`);
  if (input.amountIdr > balanceIdr)
    throw new AuthError(
      422,
      `Pembayaran melebihi saldo kasbon ${customer.name} (${rupiah.format(balanceIdr)}).`,
    );

  let shiftId: string | null = null;
  if (input.method === "cash") {
    const rows = await db
      .select({ id: shifts.id })
      .from(shifts)
      .where(
        and(
          eq(shifts.storeId, user.storeId),
          eq(shifts.cashierId, user.id),
          eq(shifts.status, "open"),
        ),
      )
      .limit(1);
    if (!rows[0])
      throw new AuthError(
        409,
        "Pembayaran kasbon tunai butuh shift terbuka supaya kas tercatat. Buka shift dulu, atau terima lewat QRIS/transfer.",
      );
    shiftId = rows[0].id;
  }

  const note = (input.note ?? "").trim() || null;
  const entryId = crypto.randomUUID();
  const statements: unknown[] = [
    db.insert(kasbonEntries).values({
      id: entryId,
      storeId: user.storeId,
      customerId,
      kind: "payment",
      amountIdr: input.amountIdr,
      saleId: null,
      method: input.method,
      shiftId,
      note,
      actorId: user.id,
      createdAt: now,
    }),
  ];
  if (shiftId) {
    statements.push(
      db.insert(cashMovements).values({
        id: crypto.randomUUID(),
        storeId: user.storeId,
        shiftId,
        kind: "in",
        amountIdr: input.amountIdr,
        note: `Pembayaran kasbon ${customer.name}`,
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
      "kasbon.payment",
      { customerId, amountIdr: input.amountIdr, method: input.method, shiftId },
      now,
    ),
  );
  await db.batch(statements as never);
  return getCustomer(db, user, customerId);
}

/** Ringkasan kasbon beredar toko untuk dashboard pemilik. */
export async function kasbonSummary(
  db: Db,
  user: SessionUser,
): Promise<{ totalIdr: number; customerCount: number }> {
  const rows = await db
    .select({
      customerId: kasbonEntries.customerId,
      balance: sql<number>`sum(case when ${kasbonEntries.kind} = 'charge' then ${kasbonEntries.amountIdr} else -${kasbonEntries.amountIdr} end)`,
    })
    .from(kasbonEntries)
    .where(eq(kasbonEntries.storeId, user.storeId))
    .groupBy(kasbonEntries.customerId);
  const owing = rows.filter((r) => Number(r.balance ?? 0) > 0);
  return {
    totalIdr: owing.reduce((sum, r) => sum + Number(r.balance ?? 0), 0),
    customerCount: owing.length,
  };
}
