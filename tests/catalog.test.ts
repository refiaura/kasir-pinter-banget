import { beforeEach, describe, expect, it } from "vitest";
import {
  createCashier,
  login,
  registerOwner,
  requireOwner,
  type Db,
  type SessionUser,
} from "@/lib/auth/service";
import {
  createCategory,
  createProduct,
  deleteCategory,
  deleteProduct,
  listCategories,
  listLowStockProducts,
  listProducts,
  listStockMovements,
  recordStockMovement,
  seedCatalog,
  updateProduct,
} from "@/lib/catalog/service";
import { getProductPhoto, uploadProductPhoto, type PhotoBucket } from "@/lib/catalog/photos";
import { products } from "@/lib/db/schema";
import { normalizeName } from "@/lib/catalog/search";
import { createTestDb } from "./helpers/d1-shim";

let db: Db;
let owner: SessionUser;
const T0 = 1_700_000_000_000;

beforeEach(async () => {
  db = createTestDb();
  owner = (
    await registerOwner(
      db,
      {
        storeName: "Warung Berkah",
        name: "Refi",
        email: "pemilik@toko.id",
        password: "password-kuat",
      },
      T0,
    )
  ).user;
});

async function makeCashier(): Promise<SessionUser> {
  await createCashier(
    db,
    owner,
    { name: "Budi", identifier: "budi", password: "password-budi" },
    T0,
  );
  return (await login(db, "budi", "password-budi", T0 + 1000)).user;
}

describe("US-004 kategori & produk CRUD", () => {
  it("tambah/ubah/hapus-lembut produk; terhapus hilang dari katalog", async () => {
    const category = await createCategory(db, owner, { name: "Mie Instan" }, T0);
    const product = await createProduct(
      db,
      owner,
      {
        name: "Indomie Goreng",
        categoryId: category.id,
        priceIdr: 3500,
        costIdr: 2900,
        barcode: "899886620001",
        initialStock: 48,
      },
      T0,
    );
    expect(product.categoryName).toBe("Mie Instan");
    expect(product.stock).toBe(48);
    // Stok awal tercatat sebagai mutasi pembelian (FR-9).
    const movements = await listStockMovements(db, owner, { productId: product.id });
    expect(movements).toHaveLength(1);
    expect(movements[0]).toMatchObject({ kind: "purchase", qtyDelta: 48, stockAfter: 48 });

    const updated = await updateProduct(
      db,
      owner,
      product.id,
      { name: "Indomie Goreng Spesial", categoryId: category.id, priceIdr: 4000, costIdr: 3000 },
      T0 + 1,
    );
    expect(updated.name).toBe("Indomie Goreng Spesial");
    expect(updated.stock).toBe(48); // stok tidak berubah lewat edit produk

    await deleteProduct(db, owner, product.id, T0 + 2);
    const listed = await listProducts(db, owner, {});
    expect(listed.total).toBe(0);
    // Riwayat mutasi tetap utuh setelah hapus-lembut.
    expect(await listStockMovements(db, owner, { productId: product.id })).toHaveLength(1);
  });

  it("harga negatif / nama kosong ditolak dengan pesan per kolom (422)", async () => {
    await expect(
      createProduct(db, owner, { name: "  ", priceIdr: -1000 }, T0),
    ).rejects.toMatchObject({
      status: 422,
      fields: {
        name: expect.stringContaining("wajib"),
        priceIdr: expect.stringContaining("negatif"),
      },
    });
  });

  it("kategori duplikat ditolak; hapus kategori melepas produknya", async () => {
    const category = await createCategory(db, owner, { name: "Minuman" }, T0);
    await expect(createCategory(db, owner, { name: "minuman" }, T0)).rejects.toMatchObject({
      status: 422,
    });
    const product = await createProduct(
      db,
      owner,
      { name: "Es Teh", categoryId: category.id, priceIdr: 6000 },
      T0,
    );
    await deleteCategory(db, owner, category.id, T0 + 1);
    expect(await listCategories(db, owner)).toHaveLength(0);
    const listed = await listProducts(db, owner, {});
    expect(listed.products[0]?.id).toBe(product.id);
    expect(listed.products[0]?.categoryId).toBeNull();
  });

  it("isolasi tenant: toko lain tidak melihat/mengubah produk & kategori toko ini", async () => {
    const category = await createCategory(db, owner, { name: "Sembako" }, T0);
    const product = await createProduct(
      db,
      owner,
      { name: "Beras 5 kg", categoryId: category.id, priceIdr: 72000 },
      T0,
    );
    const other = (
      await registerOwner(
        db,
        { storeName: "Toko Lain", name: "Lain", email: "lain@toko.id", password: "password-kuat" },
        T0,
      )
    ).user;
    expect((await listProducts(db, other, {})).total).toBe(0);
    expect(await listCategories(db, other)).toHaveLength(0);
    await expect(
      updateProduct(db, other, product.id, { name: "Bajak", priceIdr: 1 }, T0),
    ).rejects.toMatchObject({ status: 404 });
    await expect(deleteProduct(db, other, product.id, T0)).rejects.toMatchObject({ status: 404 });
    await expect(
      recordStockMovement(db, other, { productId: product.id, kind: "purchase", qty: 5 }, T0),
    ).rejects.toMatchObject({ status: 404 });
    // Kategori toko lain tidak bisa dipakai produk toko ini.
    await expect(
      createProduct(db, other, { name: "X", categoryId: category.id, priceIdr: 1000 }, T0),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("kasir boleh baca katalog, tulis ditolak 403 di server", async () => {
    await createProduct(db, owner, { name: "Kopi Sachet", priceIdr: 2000, initialStock: 10 }, T0);
    const cashier = await makeCashier();
    expect((await listProducts(db, cashier, {})).total).toBe(1);
    // Route handler memakai requireOwner sebelum service tulis.
    expect(() => requireOwner(cashier)).toThrowError(expect.objectContaining({ status: 403 }));
  });
});

describe("FR-8 pencarian toleran typo, saring, paginasi", () => {
  it("katalog 300 produk: 'indomi' dan typo 'indomei' menemukan Indomie, terukur cepat", async () => {
    const rows = [];
    for (let i = 0; i < 299; i++) {
      const name = `Produk Contoh Nomor ${i + 1}`;
      rows.push({
        id: crypto.randomUUID(),
        storeId: owner.storeId,
        categoryId: null,
        name,
        nameNormalized: normalizeName(name),
        priceIdr: 1000 + i,
        costIdr: 500,
        stock: 10,
        lowStockThreshold: 5,
        barcode: null,
        photoKey: null,
        createdAt: T0,
        updatedAt: T0,
        deletedAt: null,
      });
    }
    rows.push({
      id: crypto.randomUUID(),
      storeId: owner.storeId,
      categoryId: null,
      name: "Indomie Goreng",
      nameNormalized: normalizeName("Indomie Goreng"),
      priceIdr: 3500,
      costIdr: 2900,
      stock: 48,
      lowStockThreshold: 12,
      barcode: "899886620001",
      photoKey: null,
      createdAt: T0,
      updatedAt: T0,
      deletedAt: null,
    });
    for (let i = 0; i < rows.length; i += 50) {
      await db.insert(products).values(rows.slice(i, i + 50));
    }

    const started = performance.now();
    const typo = await listProducts(db, owner, { q: "indomi" });
    const elapsedMs = performance.now() - started;
    console.log(`[pencarian] 300 produk, q='indomi': ${elapsedMs.toFixed(2)} ms`);
    expect(typo.products[0]?.name).toBe("Indomie Goreng");
    expect(elapsedMs).toBeLessThan(100);

    const transposed = await listProducts(db, owner, { q: "indomei" });
    expect(transposed.products.map((p) => p.name)).toContain("Indomie Goreng");

    const byBarcode = await listProducts(db, owner, { q: "899886620001" });
    expect(byBarcode.products[0]?.name).toBe("Indomie Goreng");

    const none = await listProducts(db, owner, { q: "susu segar" });
    expect(none.total).toBe(0);
  });

  it("saring kategori + stok menipis + paginasi", async () => {
    const minuman = await createCategory(db, owner, { name: "Minuman" }, T0);
    for (let i = 0; i < 30; i++) {
      await createProduct(
        db,
        owner,
        {
          name: `Minuman ${String(i + 1).padStart(2, "0")}`,
          categoryId: minuman.id,
          priceIdr: 5000,
          initialStock: i < 3 ? 2 : 50,
          lowStockThreshold: 5,
        },
        T0 + i,
      );
    }
    await createProduct(db, owner, { name: "Beras", priceIdr: 72000, initialStock: 1 }, T0);

    const page1 = await listProducts(db, owner, { categoryId: minuman.id, page: 1, pageSize: 10 });
    expect(page1.total).toBe(30);
    expect(page1.totalPages).toBe(3);
    expect(page1.products).toHaveLength(10);
    const page3 = await listProducts(db, owner, { categoryId: minuman.id, page: 3, pageSize: 10 });
    expect(page3.products).toHaveLength(10);
    expect(page3.products[0]?.name).not.toBe(page1.products[0]?.name);

    const low = await listProducts(db, owner, { lowStockOnly: true });
    expect(low.total).toBe(4); // 3 minuman + beras
    expect(low.products.every((p) => p.isLowStock)).toBe(true);
  });
});

describe("US-005 mutasi stok & stok menipis", () => {
  it("stok masuk menambah stok + harga modal terakhir; penyesuaian wajib alasan", async () => {
    const product = await createProduct(
      db,
      owner,
      { name: "Minyak Goreng 1 L", priceIdr: 19000, costIdr: 16000, initialStock: 5 },
      T0,
    );
    const purchase = await recordStockMovement(
      db,
      owner,
      { productId: product.id, kind: "purchase", qty: 20, costIdr: 16500 },
      T0 + 1,
    );
    expect(purchase.product.stock).toBe(25);
    expect(purchase.product.costIdr).toBe(16500);
    expect(purchase.movement).toMatchObject({ qtyDelta: 20, stockAfter: 25, costIdr: 16500 });

    await expect(
      recordStockMovement(
        db,
        owner,
        { productId: product.id, kind: "adjustment", qty: -2 },
        T0 + 2,
      ),
    ).rejects.toMatchObject({ status: 422, fields: { reason: expect.stringContaining("wajib") } });

    const adjustment = await recordStockMovement(
      db,
      owner,
      { productId: product.id, kind: "adjustment", qty: -2, reason: "Botol pecah" },
      T0 + 3,
    );
    expect(adjustment.product.stock).toBe(23);
    expect(adjustment.movement.actorName).toBe("Refi");

    await expect(
      recordStockMovement(
        db,
        owner,
        { productId: product.id, kind: "adjustment", qty: -100, reason: "Salah hitung" },
        T0 + 4,
      ),
    ).rejects.toMatchObject({ status: 422 });

    const history = await listStockMovements(db, owner, { productId: product.id });
    expect(history.map((m) => m.kind)).toEqual(["adjustment", "purchase", "purchase"]);
  });

  it("produk di bawah ambang masuk daftar stok menipis dashboard (FR-10)", async () => {
    await createProduct(
      db,
      owner,
      { name: "Gula 1 kg", priceIdr: 17500, initialStock: 3, lowStockThreshold: 5 },
      T0,
    );
    await createProduct(
      db,
      owner,
      { name: "Kopi Sachet", priceIdr: 2000, initialStock: 100, lowStockThreshold: 20 },
      T0,
    );
    const low = await listLowStockProducts(db, owner);
    expect(low.map((p) => p.name)).toEqual(["Gula 1 kg"]);
    expect(low[0]?.isLowStock).toBe(true);
  });
});

describe("US-006 seed katalog contoh", () => {
  it("seed kelontong mengisi kategori+produk+stok; seed kedua ditolak 409", async () => {
    const result = await seedCatalog(db, owner, "kelontong", T0);
    expect(result.products).toBeGreaterThanOrEqual(10);
    expect(result.categories).toBeGreaterThanOrEqual(3);
    const listed = await listProducts(db, owner, { q: "indomi", pageSize: 50 });
    expect(listed.products.length).toBeGreaterThanOrEqual(2);
    expect(listed.products[0]?.stock).toBeGreaterThan(0);
    // Stok seed tertelusur sebagai mutasi pembelian.
    const movements = await listStockMovements(db, owner, { limit: 200 });
    expect(movements.length).toBe(result.products);

    await expect(seedCatalog(db, owner, "kedai", T0 + 1)).rejects.toMatchObject({ status: 409 });
  });

  it("seed ditolak bila katalog sudah berisi produk manual", async () => {
    await createProduct(db, owner, { name: "Produk Sendiri", priceIdr: 1000 }, T0);
    await expect(seedCatalog(db, owner, "bangunan", T0)).rejects.toMatchObject({ status: 409 });
  });
});

describe("foto produk R2 (shim bucket)", () => {
  function fakeBucket(): PhotoBucket & { store: Map<string, ArrayBuffer> } {
    const store = new Map<string, ArrayBuffer>();
    const types = new Map<string, string>();
    return {
      store,
      async put(key, value, options) {
        store.set(key, value);
        types.set(key, options?.httpMetadata?.contentType ?? "");
      },
      async get(key) {
        const value = store.get(key);
        if (!value) return null;
        return {
          body: new Response(value).body as ReadableStream,
          httpMetadata: { contentType: types.get(key) },
        };
      },
    };
  }

  const pngBytes = () => {
    const bytes = new Uint8Array(64);
    bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    return bytes.buffer;
  };

  it("unggah PNG valid tersimpan berawalan toko; serve hanya untuk toko sendiri", async () => {
    const bucket = fakeBucket();
    const uploaded = await uploadProductPhoto(bucket, owner, { bytes: pngBytes() });
    expect(uploaded.photoKey).toMatch(new RegExp(`^stores/${owner.storeId}/products/.+\\.png$`));
    expect(uploaded.photoUrl).toBe(`/api/photos/${uploaded.photoKey}`);

    const served = await getProductPhoto(bucket, owner, uploaded.photoKey);
    expect(served.contentType).toBe("image/png");

    const other = (
      await registerOwner(
        db,
        { storeName: "Lain", name: "L", email: "lain2@toko.id", password: "password-kuat" },
        T0,
      )
    ).user;
    await expect(getProductPhoto(bucket, other, uploaded.photoKey)).rejects.toMatchObject({
      status: 404,
    });
    // photoKey toko lain tidak bisa ditempel ke produk toko ini.
    await expect(
      createProduct(db, other, { name: "X", priceIdr: 1000, photoKey: uploaded.photoKey }, T0),
    ).rejects.toMatchObject({ status: 422 });
  });

  it("tipe bukan gambar 415, berkas terlalu besar 413", async () => {
    const bucket = fakeBucket();
    await expect(
      uploadProductPhoto(bucket, owner, {
        bytes: new TextEncoder().encode("bukan gambar sama sekali").buffer as ArrayBuffer,
      }),
    ).rejects.toMatchObject({ status: 415 });
    const big = new Uint8Array(2 * 1024 * 1024 + 1);
    big.set([0x89, 0x50, 0x4e, 0x47]);
    await expect(uploadProductPhoto(bucket, owner, { bytes: big.buffer })).rejects.toMatchObject({
      status: 413,
    });
  });
});
