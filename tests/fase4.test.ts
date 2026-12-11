import { beforeEach, describe, expect, it } from "vitest";
import { createCashier, login, registerOwner, type Db, type SessionUser } from "@/lib/auth/service";
import { createProduct, getProduct } from "@/lib/catalog/service";
import {
  createCustomer,
  deleteCustomer,
  getCustomer,
  kasbonBalance,
  listCustomers,
  normalizeWhatsapp,
  payKasbon,
} from "@/lib/customers/service";
import {
  closeShift,
  createSale,
  getCurrentShift,
  listSales,
  openShift,
  voidSale,
} from "@/lib/pos/service";
import { getDashboardSummary, getReport } from "@/lib/reports/service";
import { auditLogs } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { createTestDb } from "./helpers/d1-shim";

let db: Db;
let owner: SessionUser;
let cashier: SessionUser;
let productId: string;
// 2023-11-14T22:13:20Z = 2023-11-15 05:13 Jakarta.
const T0 = 1_700_000_000_000;
const DAY = 24 * 60 * 60 * 1000;

beforeEach(async () => {
  db = createTestDb();
  owner = (
    await registerOwner(
      db,
      {
        storeName: "Warung Berkah",
        name: "Refi",
        email: "pemilik@toko.id",
        password: "password-pemilik",
      },
      T0,
    )
  ).user;
  await createCashier(
    db,
    owner,
    { name: "Budi", identifier: "budi", password: "password-budi" },
    T0,
  );
  cashier = (await login(db, "budi", "password-budi", T0 + 1000)).user;
  const product = await createProduct(
    db,
    owner,
    { name: "Indomie Goreng", priceIdr: 3500, costIdr: 2900, initialStock: 20 },
    T0,
  );
  productId = product.id;
});

async function makeCustomer(whatsapp: string | null = "081234567890") {
  return createCustomer(db, cashier, { name: "Bu Sari", whatsapp }, T0 + 1500);
}

function kasbonSale(customerId: string | null, overrides: Record<string, unknown> = {}) {
  return {
    clientTxnId: "txn-kasbon-001",
    items: [{ productId, qty: 2 }],
    clientTotalIdr: 7000,
    payments: [{ method: "kasbon" as const, amountIdr: 7000 }],
    customerId,
    ...overrides,
  };
}

describe("US-014 pelanggan", () => {
  it("normalisasi WhatsApp Indonesia dan pengingat wa.me terisi", async () => {
    expect(normalizeWhatsapp("0812-3456-7890")).toEqual({ value: "6281234567890", valid: true });
    expect(normalizeWhatsapp("+62 812 3456 7890").value).toBe("6281234567890");
    expect(normalizeWhatsapp("81234567890").value).toBe("6281234567890");
    expect(normalizeWhatsapp("")).toEqual({ value: null, valid: true });
    expect(normalizeWhatsapp("12345").valid).toBe(false);
    await expect(
      createCustomer(db, owner, { name: "X", whatsapp: "12345" }, T0),
    ).rejects.toMatchObject({ status: 422 });

    const customer = await makeCustomer();
    expect(customer.whatsapp).toBe("6281234567890");
    expect(customer.balanceIdr).toBe(0);
    expect(customer.reminderUrl).toBeNull(); // saldo nol: tidak ada pengingat
  });

  it("hapus pelanggan bersaldo ditolak; saldo nol boleh", async () => {
    const customer = await makeCustomer();
    await openShift(db, cashier, { openingCashIdr: 100_000 }, T0 + 2000);
    await createSale(db, cashier, kasbonSale(customer.id), T0 + 3000);
    await expect(deleteCustomer(db, owner, customer.id, T0 + 4000)).rejects.toMatchObject({
      status: 409,
    });
    await payKasbon(db, cashier, customer.id, { amountIdr: 7000, method: "cash" }, T0 + 5000);
    await deleteCustomer(db, owner, customer.id, T0 + 6000);
    expect(await listCustomers(db, owner)).toHaveLength(0);
  });
});

describe("US-012 jual kasbon", () => {
  it("kasbon tanpa pelanggan ditolak; dengan pelanggan saldo+stok benar, kas shift tidak bertambah", async () => {
    const customer = await makeCustomer();
    await openShift(db, cashier, { openingCashIdr: 100_000 }, T0 + 2000);
    await expect(createSale(db, cashier, kasbonSale(null), T0 + 3000)).rejects.toMatchObject({
      status: 422,
    });
    await expect(
      createSale(db, cashier, kasbonSale("pelanggan-ngawur"), T0 + 3000),
    ).rejects.toMatchObject({ status: 404 });

    const sale = await createSale(db, cashier, kasbonSale(customer.id), T0 + 4000);
    expect(sale.customerName).toBe("Bu Sari");
    expect(sale.payments).toEqual([
      { method: "kasbon", amountIdr: 7000, tenderedIdr: null, changeIdr: null },
    ]);
    expect((await getProduct(db, owner, productId)).stock).toBe(18);
    expect(await kasbonBalance(db, owner.storeId, customer.id)).toBe(7000);
    const shift = await getCurrentShift(db, cashier);
    expect(shift?.expectedCashIdr).toBe(100_000); // kasbon tidak menambah kas
    expect(shift?.salesTotalIdr).toBe(7000);

    const detail = await getCustomer(db, owner, customer.id);
    expect(detail.entries[0]).toMatchObject({ kind: "charge", amountIdr: 7000 });
    expect(detail.reminderUrl).toContain("https://wa.me/6281234567890?text=");
    expect(decodeURIComponent(detail.reminderUrl ?? "")).toContain("Bu Sari");
  });

  it("split kasbon + tunai: hanya bagian kasbon jadi saldo, tunai masuk kas", async () => {
    const customer = await makeCustomer();
    await openShift(db, cashier, { openingCashIdr: 0 }, T0 + 2000);
    const sale = await createSale(
      db,
      cashier,
      kasbonSale(customer.id, {
        payments: [
          { method: "cash", amountIdr: 3000, tenderedIdr: 5000 },
          { method: "kasbon", amountIdr: 4000 },
        ],
      }),
      T0 + 3000,
    );
    expect(sale.changeIdr).toBe(2000);
    expect(await kasbonBalance(db, owner.storeId, customer.id)).toBe(4000);
    expect((await getCurrentShift(db, cashier))?.expectedCashIdr).toBe(3000);
  });
});

describe("US-014 pembayaran kasbon", () => {
  it("bayar sebagian mengurangi saldo dan masuk kas shift; overpayment ditolak", async () => {
    const customer = await makeCustomer();
    await openShift(db, cashier, { openingCashIdr: 100_000 }, T0 + 2000);
    await createSale(db, cashier, kasbonSale(customer.id), T0 + 3000);

    await expect(
      payKasbon(db, cashier, customer.id, { amountIdr: 8000, method: "cash" }, T0 + 4000),
    ).rejects.toMatchObject({ status: 422 });

    const after = await payKasbon(
      db,
      cashier,
      customer.id,
      { amountIdr: 3000, method: "cash" },
      T0 + 5000,
    );
    expect(after.balanceIdr).toBe(4000);
    expect(after.entries[0]).toMatchObject({ kind: "payment", amountIdr: 3000, method: "cash" });
    // Tunai pembayaran kasbon masuk kas shift terbuka.
    expect((await getCurrentShift(db, cashier))?.expectedCashIdr).toBe(103_000);

    // QRIS tidak butuh shift dan tidak mengubah kas.
    const done = await payKasbon(
      db,
      owner,
      customer.id,
      { amountIdr: 4000, method: "qris" },
      T0 + 6000,
    );
    expect(done.balanceIdr).toBe(0);
    await expect(
      payKasbon(db, cashier, customer.id, { amountIdr: 1000, method: "cash" }, T0 + 7000),
    ).rejects.toMatchObject({ status: 422 });
  });

  it("pembayaran tunai tanpa shift terbuka ditolak 409", async () => {
    const customer = await makeCustomer();
    await openShift(db, cashier, { openingCashIdr: 0 }, T0 + 2000);
    await createSale(db, cashier, kasbonSale(customer.id), T0 + 3000);
    await closeShift(db, cashier, { denominations: {} }, T0 + 4000);
    await expect(
      payKasbon(db, cashier, customer.id, { amountIdr: 1000, method: "cash" }, T0 + 5000),
    ).rejects.toMatchObject({ status: 409 });
  });
});

describe("isolasi tenant pelanggan/kasbon", () => {
  it("toko lain tidak melihat pelanggan, saldo, atau bisa membayar kasbonnya", async () => {
    const customer = await makeCustomer();
    await openShift(db, cashier, { openingCashIdr: 0 }, T0 + 2000);
    await createSale(db, cashier, kasbonSale(customer.id), T0 + 3000);

    const other = (
      await registerOwner(
        db,
        { storeName: "Toko Lain", name: "Lain", email: "lain@toko.id", password: "password-lain" },
        T0,
      )
    ).user;
    expect(await listCustomers(db, other)).toHaveLength(0);
    await expect(getCustomer(db, other, customer.id)).rejects.toMatchObject({ status: 404 });
    await expect(
      payKasbon(db, other, customer.id, { amountIdr: 1000, method: "qris" }, T0 + 4000),
    ).rejects.toMatchObject({ status: 404 });
    // Pelanggan toko lain tidak bisa dipakai kasbon di toko ini.
    const otherCustomer = await createCustomer(db, other, { name: "Orang Lain" }, T0);
    await expect(
      createSale(
        db,
        cashier,
        kasbonSale(otherCustomer.id, { clientTxnId: "txn-kasbon-002" }),
        T0 + 5000,
      ),
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe("US-015 laporan pemilik", () => {
  it("angka laporan cocok riwayat, batas hari Jakarta, kasir 403", async () => {
    const customer = await makeCustomer();
    await openShift(db, cashier, { openingCashIdr: 0 }, T0 + 2000);
    // T0 = 15 Nov 2023 Jakarta. Jual tunai 7000 + kasbon 3500 hari itu.
    await createSale(
      db,
      cashier,
      {
        clientTxnId: "txn-laporan-01",
        items: [{ productId, qty: 2 }],
        clientTotalIdr: 7000,
        payments: [{ method: "cash", amountIdr: 7000, tenderedIdr: 7000 }],
      },
      T0 + 3000,
    );
    await createSale(
      db,
      cashier,
      kasbonSale(customer.id, {
        clientTxnId: "txn-laporan-02",
        items: [{ productId, qty: 1 }],
        clientTotalIdr: 3500,
        payments: [{ method: "kasbon", amountIdr: 3500 }],
      }),
      T0 + 4000,
    );
    // Transaksi 16 Nov Jakarta (T0 + 1 hari) tidak masuk rentang 15 Nov.
    await createSale(
      db,
      cashier,
      {
        clientTxnId: "txn-laporan-03",
        items: [{ productId, qty: 1 }],
        clientTotalIdr: 3500,
        payments: [{ method: "qris", amountIdr: 3500 }],
      },
      T0 + DAY,
    );

    const report = await getReport(db, owner, { from: "2023-11-15", to: "2023-11-15" });
    expect(report.omzetIdr).toBe(10_500);
    expect(report.salesCount).toBe(2);
    expect(report.byMethod.find((m) => m.method === "cash")?.amountIdr).toBe(7000);
    expect(report.byMethod.find((m) => m.method === "kasbon")?.amountIdr).toBe(3500);
    expect(report.byMethod.find((m) => m.method === "qris")?.amountIdr).toBe(0);
    expect(report.topProducts[0]).toMatchObject({ productName: "Indomie Goreng", qty: 3 });
    expect(report.byCashier[0]).toMatchObject({ cashierName: "Budi", omzetIdr: 10_500 });
    expect(report.daily).toEqual([{ date: "2023-11-15", omzetIdr: 10_500, salesCount: 2 }]);

    // Cocok dengan riwayat rentang sama.
    const history = await listSales(db, owner, {
      fromMs: Date.UTC(2023, 10, 14, 17, 0, 0),
      toMs: Date.UTC(2023, 10, 15, 17, 0, 0),
      limit: 100,
    });
    expect(history.reduce((sum, s) => sum + s.totalIdr, 0)).toBe(report.omzetIdr);

    // Hari kosong tampil nol.
    const empty = await getReport(db, owner, { from: "2023-11-13", to: "2023-11-14" });
    expect(empty.daily).toEqual([
      { date: "2023-11-13", omzetIdr: 0, salesCount: 0 },
      { date: "2023-11-14", omzetIdr: 0, salesCount: 0 },
    ]);

    await expect(
      getReport(db, cashier, { from: "2023-11-15", to: "2023-11-15" }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(getDashboardSummary(db, cashier, T0)).rejects.toMatchObject({ status: 403 });

    const summary = await getDashboardSummary(db, owner, T0 + 5000);
    expect(summary.today).toBe("2023-11-15");
    expect(summary.todayOmzetIdr).toBe(10_500);
    expect(summary.last7Days).toHaveLength(7);
    expect(summary.last7Days[6]).toMatchObject({ date: "2023-11-15", omzetIdr: 10_500 });
  });

  it("riwayat tersaring metode/kasir; kasir hanya miliknya", async () => {
    const customer = await makeCustomer();
    await openShift(db, cashier, { openingCashIdr: 0 }, T0 + 2000);
    await createSale(db, cashier, kasbonSale(customer.id), T0 + 3000);
    await openShift(db, owner, { openingCashIdr: 0 }, T0 + 2000);
    await createSale(
      db,
      owner,
      {
        clientTxnId: "txn-riwayat-02",
        items: [{ productId, qty: 1 }],
        clientTotalIdr: 3500,
        payments: [{ method: "cash", amountIdr: 3500, tenderedIdr: 3500 }],
      },
      T0 + 4000,
    );
    expect(await listSales(db, owner, { method: "kasbon" })).toHaveLength(1);
    expect(await listSales(db, owner, { cashierId: cashier.id })).toHaveLength(1);
    expect(await listSales(db, cashier)).toHaveLength(1);
    expect((await listSales(db, cashier))[0]?.cashierId).toBe(cashier.id);
  });
});

describe("US-016 void", () => {
  it("void tunai pemilik: stok kembali, kas shift terbuka turun, audit tercatat, dobel ditolak, tak masuk omzet", async () => {
    await openShift(db, cashier, { openingCashIdr: 100_000 }, T0 + 2000);
    const sale = await createSale(
      db,
      cashier,
      {
        clientTxnId: "txn-void-00001",
        items: [{ productId, qty: 2 }],
        clientTotalIdr: 7000,
        payments: [{ method: "cash", amountIdr: 7000, tenderedIdr: 10_000 }],
      },
      T0 + 3000,
    );
    expect((await getProduct(db, owner, productId)).stock).toBe(18);
    expect((await getCurrentShift(db, cashier))?.expectedCashIdr).toBe(107_000);

    await expect(voidSale(db, owner, sale.id, { reason: "  " }, T0 + 4000)).rejects.toMatchObject({
      status: 422,
    });
    const voided = await voidSale(db, owner, sale.id, { reason: "Salah input" }, T0 + 5000);
    expect(voided.status).toBe("void");
    expect(voided.voidReason).toBe("Salah input");
    expect(voided.voidedByName).toBe("Refi");
    expect((await getProduct(db, owner, productId)).stock).toBe(20);
    expect((await getCurrentShift(db, cashier))?.expectedCashIdr).toBe(100_000);

    await expect(voidSale(db, owner, sale.id, { reason: "Lagi" }, T0 + 6000)).rejects.toMatchObject(
      { status: 409 },
    );

    const report = await getReport(db, owner, { from: "2023-11-15", to: "2023-11-15" });
    expect(report.omzetIdr).toBe(0);
    expect(report.voidCount).toBe(1);
    expect(report.voidIdr).toBe(7000);

    const audits = await db.select().from(auditLogs).where(eq(auditLogs.action, "sales.void"));
    expect(audits).toHaveLength(1);
    expect(JSON.parse(audits[0]?.detail ?? "{}")).toMatchObject({
      receiptNo: sale.receiptNo,
      reason: "Salah input",
      approvedBy: owner.id,
    });
  });

  it("void kasbon membalik saldo; kasir butuh persetujuan pemilik", async () => {
    const customer = await makeCustomer();
    await openShift(db, cashier, { openingCashIdr: 0 }, T0 + 2000);
    const sale = await createSale(db, cashier, kasbonSale(customer.id), T0 + 3000);
    expect(await kasbonBalance(db, owner.storeId, customer.id)).toBe(7000);

    await expect(
      voidSale(db, cashier, sale.id, { reason: "Batal" }, T0 + 4000),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      voidSale(
        db,
        cashier,
        sale.id,
        {
          reason: "Batal",
          approval: { identifier: "pemilik@toko.id", password: "salah-password" },
        },
        T0 + 4000,
      ),
    ).rejects.toMatchObject({ status: 403 });

    const voided = await voidSale(
      db,
      cashier,
      sale.id,
      {
        reason: "Pelanggan batal",
        approval: { identifier: "pemilik@toko.id", password: "password-pemilik" },
      },
      T0 + 5000,
    );
    expect(voided.voidApprovedByName).toBe("Refi");
    expect(await kasbonBalance(db, owner.storeId, customer.id)).toBe(0);
    expect((await getProduct(db, owner, productId)).stock).toBe(20);
    const detail = await getCustomer(db, owner, customer.id);
    expect(detail.entries[0]).toMatchObject({ kind: "void", amountIdr: 7000 });
  });

  it("void kasbon yang sudah dibayar sebagian ditolak 409", async () => {
    const customer = await makeCustomer();
    await openShift(db, cashier, { openingCashIdr: 0 }, T0 + 2000);
    const sale = await createSale(db, cashier, kasbonSale(customer.id), T0 + 3000);
    await payKasbon(db, cashier, customer.id, { amountIdr: 3000, method: "cash" }, T0 + 4000);
    await expect(
      voidSale(db, owner, sale.id, { reason: "Batal" }, T0 + 5000),
    ).rejects.toMatchObject({ status: 409 });
    expect(await kasbonBalance(db, owner.storeId, customer.id)).toBe(4000);
  });

  it("void sesudah shift asal tutup: kas keluar dicatat di shift terbuka pelaku", async () => {
    await openShift(db, cashier, { openingCashIdr: 100_000 }, T0 + 2000);
    const sale = await createSale(
      db,
      cashier,
      {
        clientTxnId: "txn-void-00002",
        items: [{ productId, qty: 2 }],
        clientTotalIdr: 7000,
        payments: [{ method: "cash", amountIdr: 7000, tenderedIdr: 7000 }],
      },
      T0 + 3000,
    );
    const closed = await closeShift(
      db,
      cashier,
      { denominations: { "100000": 1, "5000": 1, "2000": 1 } },
      T0 + 4000,
    );
    expect(closed.varianceIdr).toBe(0);

    // Pemilik membuka shift baru lalu void: uang kembali keluar dari laci shift ini.
    await openShift(db, owner, { openingCashIdr: 107_000 }, T0 + 5000);
    await voidSale(db, owner, sale.id, { reason: "Komplain pelanggan" }, T0 + 6000);
    const ownerShift = await getCurrentShift(db, owner);
    expect(ownerShift?.cashOutIdr).toBe(7000);
    expect(ownerShift?.expectedCashIdr).toBe(100_000);
    expect((await getProduct(db, owner, productId)).stock).toBe(20);
  });

  it("kasir tidak bisa void transaksi kasir lain", async () => {
    await openShift(db, owner, { openingCashIdr: 0 }, T0 + 2000);
    const sale = await createSale(
      db,
      owner,
      {
        clientTxnId: "txn-void-00003",
        items: [{ productId, qty: 1 }],
        clientTotalIdr: 3500,
        payments: [{ method: "cash", amountIdr: 3500, tenderedIdr: 3500 }],
      },
      T0 + 3000,
    );
    await expect(
      voidSale(
        db,
        cashier,
        sale.id,
        {
          reason: "Batal",
          approval: { identifier: "pemilik@toko.id", password: "password-pemilik" },
        },
        T0 + 4000,
      ),
    ).rejects.toMatchObject({ status: 404 });
  });
});
