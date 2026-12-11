import { beforeEach, describe, expect, it } from "vitest";
import { createCashier, login, registerOwner, type Db, type SessionUser } from "@/lib/auth/service";
import { createProduct, getProduct, listStockMovements } from "@/lib/catalog/service";
import {
  closeShift,
  createSale,
  getCurrentShift,
  getSale,
  listSales,
  openShift,
  recordCashMovement,
  updateStoreSettings,
} from "@/lib/pos/service";
import { createTestDb } from "./helpers/d1-shim";

let db: Db;
let owner: SessionUser;
let cashier: SessionUser;
let productId: string;
const T0 = 1_700_000_000_000; // 2023-11-14 UTC = 2023-11-15 Jakarta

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
    { name: "Indomie Goreng", priceIdr: 3500, costIdr: 2900, initialStock: 10 },
    T0,
  );
  productId = product.id;
});

async function openCashierShift(openingCashIdr = 100_000) {
  return openShift(db, cashier, { openingCashIdr }, T0 + 2000);
}

function cashSale(overrides: Record<string, unknown> = {}) {
  return {
    clientTxnId: "txn-00000001",
    items: [{ productId, qty: 2 }],
    clientTotalIdr: 7000,
    payments: [{ method: "cash" as const, amountIdr: 7000, tenderedIdr: 10_000 }],
    ...overrides,
  };
}

describe("US-007/US-013 shift", () => {
  it("buka shift; shift kedua ditolak; transaksi tanpa shift ditolak", async () => {
    await expect(createSale(db, cashier, cashSale(), T0 + 1500)).rejects.toMatchObject({
      status: 409,
    });
    const shift = await openCashierShift();
    expect(shift.status).toBe("open");
    expect(shift.expectedCashIdr).toBe(100_000);
    await expect(openShift(db, cashier, { openingCashIdr: 0 }, T0 + 3000)).rejects.toMatchObject({
      status: 409,
    });
    // Pemilik boleh shift atas akunnya sendiri (matriks izin).
    const ownerShift = await openShift(db, owner, { openingCashIdr: 50_000 }, T0 + 3000);
    expect(ownerShift.cashierId).toBe(owner.id);
  });

  it("kas masuk/keluar wajib keterangan dan masuk hitungan; tutup shift selisih benar", async () => {
    await openCashierShift(100_000);
    await expect(
      recordCashMovement(db, cashier, { kind: "out", amountIdr: 5000, note: " " }, T0 + 3000),
    ).rejects.toMatchObject({ status: 422 });
    await recordCashMovement(
      db,
      cashier,
      { kind: "out", amountIdr: 20_000, note: "Beli es batu" },
      T0 + 3000,
    );
    await createSale(db, cashier, cashSale(), T0 + 4000); // tunai masuk 7.000
    const current = await getCurrentShift(db, cashier);
    expect(current?.expectedCashIdr).toBe(100_000 - 20_000 + 7000);
    expect(current?.salesCount).toBe(1);

    // Fisik: 50rb + 20rb + 10rb + 5rb + 1000 = 86.000, selisih -1.000.
    const closed = await closeShift(
      db,
      cashier,
      { denominations: { "50000": 1, "20000": 1, "10000": 1, "5000": 1, "1000": 1 } },
      T0 + 5000,
    );
    expect(closed.status).toBe("closed");
    expect(closed.expectedCashIdr).toBe(87_000);
    expect(closed.countedCashIdr).toBe(86_000);
    expect(closed.varianceIdr).toBe(-1000);
    expect(await getCurrentShift(db, cashier)).toBeNull();
    // Shift tertutup tidak bisa ditutup/dibuka lagi sebagai shift yang sama;
    // buka baru adalah shift baru.
    await expect(closeShift(db, cashier, { denominations: {} }, T0 + 6000)).rejects.toMatchObject({
      status: 409,
    });
    const reopened = await openShift(db, cashier, { openingCashIdr: 86_000 }, T0 + 7000);
    expect(reopened.id).not.toBe(closed.id);
  });
});

describe("US-009/US-010 penjualan & pembayaran", () => {
  it("jual tunai: stok berkurang tepat sekali, mutasi sale, kembalian, nomor struk Jakarta", async () => {
    await openCashierShift();
    const sale = await createSale(db, cashier, cashSale(), T0 + 4000);
    expect(sale.receiptNo).toBe("INV-20231115-0001");
    expect(sale.totalIdr).toBe(7000);
    expect(sale.changeIdr).toBe(3000);
    expect(sale.duplicate).toBe(false);
    expect((await getProduct(db, owner, productId)).stock).toBe(8);
    const movements = await listStockMovements(db, owner, { productId });
    expect(movements[0]).toMatchObject({ kind: "sale", qtyDelta: -2, stockAfter: 8 });

    // Tekan Bayar dua kali (client_txn_id sama) = satu transaksi.
    const again = await createSale(db, cashier, cashSale(), T0 + 5000);
    expect(again.duplicate).toBe(true);
    expect(again.id).toBe(sale.id);
    expect((await getProduct(db, owner, productId)).stock).toBe(8);
    expect(await listSales(db, owner)).toHaveLength(1);
  });

  it("total klien salah ditolak; stok kurang ditolak; uang tunai kurang ditolak", async () => {
    await openCashierShift();
    await expect(
      createSale(db, cashier, cashSale({ clientTotalIdr: 6000 }), T0 + 4000),
    ).rejects.toMatchObject({ status: 422 });
    await expect(
      createSale(
        db,
        cashier,
        cashSale({
          clientTxnId: "txn-00000002",
          items: [{ productId, qty: 11 }],
          clientTotalIdr: 38_500,
          payments: [{ method: "cash", amountIdr: 38_500, tenderedIdr: 50_000 }],
        }),
        T0 + 4000,
      ),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      createSale(
        db,
        cashier,
        cashSale({
          clientTxnId: "txn-00000003",
          payments: [{ method: "cash", amountIdr: 7000, tenderedIdr: 5000 }],
        }),
        T0 + 4000,
      ),
    ).rejects.toMatchObject({ status: 422 });
    expect((await getProduct(db, owner, productId)).stock).toBe(10);
  });

  it("split harus persis total; QRIS+transfer tercatat; kasbon tanpa pelanggan ditolak", async () => {
    await openCashierShift();
    await expect(
      createSale(
        db,
        cashier,
        cashSale({
          payments: [
            { method: "cash", amountIdr: 4000, tenderedIdr: 5000 },
            { method: "qris", amountIdr: 2000 },
          ],
        }),
        T0 + 4000,
      ),
    ).rejects.toMatchObject({ status: 422 });
    const sale = await createSale(
      db,
      cashier,
      cashSale({
        payments: [
          { method: "cash", amountIdr: 4000, tenderedIdr: 5000 },
          { method: "qris", amountIdr: 3000 },
        ],
      }),
      T0 + 4000,
    );
    expect(sale.payments).toHaveLength(2);
    expect(sale.changeIdr).toBe(1000);
    // Kas shift hanya bertambah dari bagian tunai.
    expect((await getCurrentShift(db, cashier))?.expectedCashIdr).toBe(104_000);

    await expect(
      createSale(
        db,
        cashier,
        cashSale({
          clientTxnId: "txn-00000009",
          payments: [{ method: "kasbon", amountIdr: 7000 }],
        }),
        T0 + 5000,
      ),
    ).rejects.toMatchObject({ status: 422 });
  });

  it("penjualan paralel tidak lost-update: stok 10, dua jual 7 -> satu lolos satu 409", async () => {
    await openCashierShift();
    const attempt = (clientTxnId: string) =>
      createSale(
        db,
        cashier,
        {
          clientTxnId,
          items: [{ productId, qty: 7 }],
          clientTotalIdr: 24_500,
          payments: [{ method: "transfer", amountIdr: 24_500 }],
        },
        T0 + 4000,
      );
    const results = await Promise.allSettled([attempt("txn-paralel-a"), attempt("txn-paralel-b")]);
    const ok = results.filter((r) => r.status === "fulfilled");
    const failed = results.filter((r) => r.status === "rejected");
    expect(ok).toHaveLength(1);
    expect(failed).toHaveLength(1);
    expect((failed[0] as PromiseRejectedResult).reason).toMatchObject({ status: 409 });
    expect((await getProduct(db, owner, productId)).stock).toBe(3);
    expect(await listSales(db, owner)).toHaveLength(1);
  });
});

describe("US-011 diskon & persetujuan pemilik", () => {
  it("dalam batas langsung; di atas batas tanpa persetujuan ditolak, dengan password pemilik lolos", async () => {
    await updateStoreSettings(db, owner, { cashierDiscountLimitIdr: 1000 }, T0 + 1500);
    await openCashierShift();
    const within = await createSale(
      db,
      cashier,
      cashSale({
        discountIdr: 1000,
        clientTotalIdr: 6000,
        payments: [{ method: "cash", amountIdr: 6000, tenderedIdr: 6000 }],
      }),
      T0 + 4000,
    );
    expect(within.discountIdr).toBe(1000);
    expect(within.discountApprovedByName).toBeNull();

    const overLimit = {
      clientTxnId: "txn-diskon-01",
      items: [{ productId, qty: 2 }],
      discountIdr: 3000,
      clientTotalIdr: 4000,
      payments: [{ method: "cash" as const, amountIdr: 4000, tenderedIdr: 4000 }],
    };
    await expect(createSale(db, cashier, overLimit, T0 + 5000)).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      createSale(
        db,
        cashier,
        { ...overLimit, approval: { identifier: "pemilik@toko.id", password: "salah-password" } },
        T0 + 5000,
      ),
    ).rejects.toMatchObject({ status: 403 });
    const approved = await createSale(
      db,
      cashier,
      { ...overLimit, approval: { identifier: "pemilik@toko.id", password: "password-pemilik" } },
      T0 + 6000,
    );
    expect(approved.discountIdr).toBe(3000);
    expect(approved.discountApprovedByName).toBe("Refi");
    expect(approved.cashierName).toBe("Budi");
  });
});

describe("isolasi tenant penjualan & shift", () => {
  it("toko lain tidak melihat penjualan; kasir hanya milik sendiri", async () => {
    await openCashierShift();
    const sale = await createSale(db, cashier, cashSale(), T0 + 4000);

    const otherOwner = (
      await registerOwner(
        db,
        { storeName: "Toko Lain", name: "Sari", email: "sari@lain.id", password: "password-sari" },
        T0 + 5000,
      )
    ).user;
    expect(await listSales(db, otherOwner)).toHaveLength(0);
    await expect(getSale(db, otherOwner, sale.id)).rejects.toMatchObject({ status: 404 });
    expect(await getCurrentShift(db, otherOwner)).toBeNull();

    // Kasir kedua di toko yang sama tidak melihat transaksi Budi.
    await createCashier(
      db,
      owner,
      { name: "Citra", identifier: "citra", password: "password-citra" },
      T0 + 6000,
    );
    const citra = (await login(db, "citra", "password-citra", T0 + 7000)).user;
    expect(await listSales(db, citra)).toHaveLength(0);
    await expect(getSale(db, citra, sale.id)).rejects.toMatchObject({ status: 404 });
    expect(await listSales(db, cashier)).toHaveLength(1);
    expect(await listSales(db, owner)).toHaveLength(1);
  });
});
