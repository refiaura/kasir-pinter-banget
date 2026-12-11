import { and, asc, desc, eq, isNull, lte, sql } from "drizzle-orm";
import { AuthError, type Db, type SessionUser } from "@/lib/auth/service";
import {
  auditLogs,
  categories,
  products,
  stockMovements,
  users,
  type Product,
} from "@/lib/db/schema";
import { normalizeName, searchScore } from "./search";
import { SEED_TEMPLATES, type SeedTemplateId } from "./seed-data";

/**
 * Layanan katalog Fase 2 (US-004..US-006, FR-7..FR-11).
 * Aturan tetap: store_id & peran dari sesi (FR-6); tulis hanya pemilik,
 * baca katalog boleh kasir login; uang integer rupiah (FR-35);
 * pesan Bahasa Indonesia (FR-36).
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

/* ------------------------------ Kategori ------------------------------ */

export interface PublicCategory {
  id: string;
  name: string;
  productCount: number;
}

export async function listCategories(db: Db, user: SessionUser): Promise<PublicCategory[]> {
  const rows = await db
    .select({
      id: categories.id,
      name: categories.name,
      productCount: sql<number>`count(${products.id})`,
    })
    .from(categories)
    .leftJoin(
      products,
      and(
        eq(products.categoryId, categories.id),
        eq(products.storeId, user.storeId),
        isNull(products.deletedAt),
      ),
    )
    .where(and(eq(categories.storeId, user.storeId), isNull(categories.deletedAt)))
    .groupBy(categories.id)
    .orderBy(asc(categories.name));
  return rows.map((r) => ({ id: r.id, name: r.name, productCount: Number(r.productCount) }));
}

async function assertCategoryNameFree(
  db: Db,
  storeId: string,
  name: string,
  exceptId?: string,
): Promise<void> {
  const rows = await db
    .select({ id: categories.id, name: categories.name })
    .from(categories)
    .where(and(eq(categories.storeId, storeId), isNull(categories.deletedAt)));
  const clash = rows.some(
    (r) => r.id !== exceptId && r.name.trim().toLowerCase() === name.trim().toLowerCase(),
  );
  if (clash) throw validationError({ name: "Kategori dengan nama itu sudah ada." });
}

export async function createCategory(
  db: Db,
  owner: SessionUser,
  input: { name: string },
  now = Date.now(),
): Promise<PublicCategory> {
  const name = input.name.trim();
  if (!name) throw validationError({ name: "Nama kategori wajib diisi." });
  if (name.length > 60) throw validationError({ name: "Nama kategori maksimal 60 karakter." });
  await assertCategoryNameFree(db, owner.storeId, name);
  const id = crypto.randomUUID();
  await db.batch([
    db.insert(categories).values({
      id,
      storeId: owner.storeId,
      name,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }),
    audit(db, owner.storeId, owner.id, "categories.create", { categoryId: id, name }, now),
  ]);
  return { id, name, productCount: 0 };
}

async function findCategory(db: Db, storeId: string, id: string) {
  const rows = await db
    .select()
    .from(categories)
    .where(
      and(eq(categories.id, id), eq(categories.storeId, storeId), isNull(categories.deletedAt)),
    )
    .limit(1);
  if (!rows[0]) throw new AuthError(404, "Kategori tidak ditemukan di toko ini.");
  return rows[0];
}

export async function updateCategory(
  db: Db,
  owner: SessionUser,
  id: string,
  input: { name: string },
  now = Date.now(),
): Promise<PublicCategory> {
  const category = await findCategory(db, owner.storeId, id);
  const name = input.name.trim();
  if (!name) throw validationError({ name: "Nama kategori wajib diisi." });
  await assertCategoryNameFree(db, owner.storeId, name, id);
  await db.batch([
    db.update(categories).set({ name, updatedAt: now }).where(eq(categories.id, category.id)),
    audit(db, owner.storeId, owner.id, "categories.update", { categoryId: id, name }, now),
  ]);
  const listed = await listCategories(db, owner);
  return listed.find((c) => c.id === id) ?? { id, name, productCount: 0 };
}

/** Hapus-lembut kategori; produknya dilepas kategorinya, tidak ikut terhapus. */
export async function deleteCategory(
  db: Db,
  owner: SessionUser,
  id: string,
  now = Date.now(),
): Promise<void> {
  const category = await findCategory(db, owner.storeId, id);
  await db.batch([
    db
      .update(categories)
      .set({ deletedAt: now, updatedAt: now })
      .where(eq(categories.id, category.id)),
    db
      .update(products)
      .set({ categoryId: null, updatedAt: now })
      .where(and(eq(products.categoryId, id), eq(products.storeId, owner.storeId))),
    audit(db, owner.storeId, owner.id, "categories.delete", { categoryId: id }, now),
  ]);
}

/* ------------------------------- Produk ------------------------------- */

export interface PublicProduct {
  id: string;
  name: string;
  categoryId: string | null;
  categoryName: string | null;
  priceIdr: number;
  costIdr: number;
  stock: number;
  lowStockThreshold: number;
  isLowStock: boolean;
  barcode: string | null;
  photoKey: string | null;
  photoUrl: string | null;
  createdAt: number;
  updatedAt: number;
}

export function photoUrlFor(photoKey: string | null): string | null {
  return photoKey ? `/api/photos/${photoKey}` : null;
}

function toPublic(row: Product, categoryName: string | null): PublicProduct {
  return {
    id: row.id,
    name: row.name,
    categoryId: row.categoryId,
    categoryName,
    priceIdr: row.priceIdr,
    costIdr: row.costIdr,
    stock: row.stock,
    lowStockThreshold: row.lowStockThreshold,
    isLowStock: row.stock <= row.lowStockThreshold,
    barcode: row.barcode,
    photoKey: row.photoKey,
    photoUrl: photoUrlFor(row.photoKey),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export interface ProductInput {
  name: string;
  categoryId?: string | null;
  priceIdr: number;
  costIdr?: number;
  lowStockThreshold?: number;
  barcode?: string | null;
  photoKey?: string | null;
  /** Hanya saat tambah: stok awal dicatat sebagai mutasi pembelian. */
  initialStock?: number;
}

function validateProductInput(
  owner: SessionUser,
  input: ProductInput,
): {
  name: string;
  priceIdr: number;
  costIdr: number;
  lowStockThreshold: number;
  barcode: string | null;
  photoKey: string | null;
} {
  const fields: Record<string, string> = {};
  const name = (input.name ?? "").trim();
  if (!name) fields.name = "Nama produk wajib diisi.";
  if (name.length > 120) fields.name = "Nama produk maksimal 120 karakter.";
  const priceIdr = input.priceIdr;
  if (!Number.isInteger(priceIdr) || priceIdr < 0)
    fields.priceIdr = "Harga jual harus bilangan bulat rupiah, tidak boleh negatif.";
  const costIdr = input.costIdr ?? 0;
  if (!Number.isInteger(costIdr) || costIdr < 0)
    fields.costIdr = "Harga modal harus bilangan bulat rupiah, tidak boleh negatif.";
  const lowStockThreshold = input.lowStockThreshold ?? 5;
  if (!Number.isInteger(lowStockThreshold) || lowStockThreshold < 0)
    fields.lowStockThreshold = "Ambang stok menipis tidak boleh negatif.";
  const barcode = input.barcode?.trim() ? input.barcode.trim() : null;
  if (barcode && barcode.length > 64) fields.barcode = "Barcode maksimal 64 karakter.";
  const photoKey = input.photoKey ?? null;
  if (photoKey && !photoKey.startsWith(`stores/${owner.storeId}/`))
    fields.photoKey = "Foto tidak ditemukan untuk toko ini.";
  if (Object.keys(fields).length > 0) throw validationError(fields);
  return { name, priceIdr, costIdr, lowStockThreshold, barcode, photoKey };
}

async function assertCategoryInStore(
  db: Db,
  storeId: string,
  categoryId: string | null | undefined,
): Promise<string | null> {
  if (!categoryId) return null;
  await findCategory(db, storeId, categoryId);
  return categoryId;
}

export async function createProduct(
  db: Db,
  owner: SessionUser,
  input: ProductInput,
  now = Date.now(),
): Promise<PublicProduct> {
  const valid = validateProductInput(owner, input);
  const categoryId = await assertCategoryInStore(db, owner.storeId, input.categoryId);
  const initialStock = input.initialStock ?? 0;
  if (!Number.isInteger(initialStock) || initialStock < 0)
    throw validationError({ initialStock: "Stok awal tidak boleh negatif." });

  const id = crypto.randomUUID();
  const insert = db.insert(products).values({
    id,
    storeId: owner.storeId,
    categoryId,
    name: valid.name,
    nameNormalized: normalizeName(valid.name),
    priceIdr: valid.priceIdr,
    costIdr: valid.costIdr,
    stock: initialStock,
    lowStockThreshold: valid.lowStockThreshold,
    barcode: valid.barcode,
    photoKey: valid.photoKey,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  });
  const log = audit(db, owner.storeId, owner.id, "products.create", { productId: id }, now);
  if (initialStock > 0) {
    await db.batch([
      insert,
      db.insert(stockMovements).values({
        id: crypto.randomUUID(),
        storeId: owner.storeId,
        productId: id,
        kind: "purchase",
        qtyDelta: initialStock,
        stockAfter: initialStock,
        costIdr: valid.costIdr,
        reason: "Stok awal",
        actorId: owner.id,
        createdAt: now,
      }),
      log,
    ]);
  } else {
    await db.batch([insert, log]);
  }
  return getProduct(db, owner, id);
}

async function findProduct(db: Db, storeId: string, id: string): Promise<Product> {
  const rows = await db
    .select()
    .from(products)
    .where(and(eq(products.id, id), eq(products.storeId, storeId), isNull(products.deletedAt)))
    .limit(1);
  if (!rows[0]) throw new AuthError(404, "Produk tidak ditemukan di toko ini.");
  return rows[0];
}

export async function getProduct(db: Db, user: SessionUser, id: string): Promise<PublicProduct> {
  const row = await findProduct(db, user.storeId, id);
  let categoryName: string | null = null;
  if (row.categoryId) {
    const cats = await db
      .select({ name: categories.name })
      .from(categories)
      .where(and(eq(categories.id, row.categoryId), isNull(categories.deletedAt)))
      .limit(1);
    categoryName = cats[0]?.name ?? null;
  }
  return toPublic(row, categoryName);
}

/** Ubah produk; stok tidak diubah dari sini — hanya lewat mutasi stok (FR-9). */
export async function updateProduct(
  db: Db,
  owner: SessionUser,
  id: string,
  input: ProductInput,
  now = Date.now(),
): Promise<PublicProduct> {
  const existing = await findProduct(db, owner.storeId, id);
  const valid = validateProductInput(owner, input);
  const categoryId = await assertCategoryInStore(db, owner.storeId, input.categoryId);
  await db.batch([
    db
      .update(products)
      .set({
        name: valid.name,
        nameNormalized: normalizeName(valid.name),
        categoryId,
        priceIdr: valid.priceIdr,
        costIdr: valid.costIdr,
        lowStockThreshold: valid.lowStockThreshold,
        barcode: valid.barcode,
        photoKey: valid.photoKey,
        updatedAt: now,
      })
      .where(eq(products.id, existing.id)),
    audit(db, owner.storeId, owner.id, "products.update", { productId: id }, now),
  ]);
  return getProduct(db, owner, id);
}

/** Hapus-lembut (FR-7): hilang dari katalog, riwayat mutasi tetap utuh. */
export async function deleteProduct(
  db: Db,
  owner: SessionUser,
  id: string,
  now = Date.now(),
): Promise<void> {
  const existing = await findProduct(db, owner.storeId, id);
  await db.batch([
    db.update(products).set({ deletedAt: now, updatedAt: now }).where(eq(products.id, existing.id)),
    audit(db, owner.storeId, owner.id, "products.delete", { productId: id }, now),
  ]);
}

export interface ListProductsQuery {
  q?: string;
  categoryId?: string | null;
  lowStockOnly?: boolean;
  page?: number;
  pageSize?: number;
}

export interface ListProductsResult {
  products: PublicProduct[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

/** FR-8: cari toleran typo + saring kategori/stok menipis + paginasi. */
export async function listProducts(
  db: Db,
  user: SessionUser,
  query: ListProductsQuery = {},
): Promise<ListProductsResult> {
  const page = Math.max(1, Math.floor(query.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.floor(query.pageSize ?? 24)));
  const conditions = [eq(products.storeId, user.storeId), isNull(products.deletedAt)];
  if (query.categoryId) conditions.push(eq(products.categoryId, query.categoryId));
  if (query.lowStockOnly) conditions.push(lte(products.stock, products.lowStockThreshold));

  const rows = await db
    .select({
      product: products,
      categoryName: categories.name,
    })
    .from(products)
    .leftJoin(categories, and(eq(categories.id, products.categoryId), isNull(categories.deletedAt)))
    .where(and(...conditions))
    .orderBy(asc(products.nameNormalized));

  const q = (query.q ?? "").trim();
  let matched = rows.map((r) => ({ row: r, score: 1 }));
  if (q) {
    matched = rows
      .map((r) => ({
        row: r,
        score: searchScore(q, r.product.nameNormalized, r.product.barcode),
      }))
      .filter((m) => m.score > 0)
      .sort((a, b) => b.score - a.score || a.row.product.name.localeCompare(b.row.product.name));
  }

  const total = matched.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageRows = matched.slice((safePage - 1) * pageSize, safePage * pageSize);
  return {
    products: pageRows.map((m) => toPublic(m.row.product, m.row.categoryName)),
    total,
    page: safePage,
    pageSize,
    totalPages,
  };
}

/** FR-10: produk menipis untuk dashboard pemilik (paling sedikit dulu). */
export async function listLowStockProducts(
  db: Db,
  user: SessionUser,
  limit = 10,
): Promise<PublicProduct[]> {
  const result = await listProducts(db, user, { lowStockOnly: true, pageSize: 100 });
  return result.products.sort((a, b) => a.stock - b.stock).slice(0, limit);
}

export async function countProducts(db: Db, user: SessionUser): Promise<number> {
  const rows = await db
    .select({ count: sql<number>`count(*)` })
    .from(products)
    .where(and(eq(products.storeId, user.storeId), isNull(products.deletedAt)));
  return Number(rows[0]?.count ?? 0);
}

/* ----------------------------- Mutasi stok ----------------------------- */

export interface PublicStockMovement {
  id: string;
  productId: string;
  productName: string;
  kind: "purchase" | "adjustment" | "sale" | "void";
  qtyDelta: number;
  stockAfter: number;
  costIdr: number | null;
  reason: string | null;
  actorName: string;
  createdAt: number;
}

export interface StockMovementInput {
  productId: string;
  kind: "purchase" | "adjustment";
  /** purchase: jumlah masuk (>0). adjustment: selisih (+/- , tidak nol). */
  qty: number;
  costIdr?: number | null;
  reason?: string | null;
}

/**
 * FR-9 / US-005: catat mutasi stok sebagai riwayat tak bisa diubah.
 * Stok produk dan baris mutasi ditulis dalam satu batch D1.
 * Pembelian memperbarui harga modal terakhir produk.
 */
export async function recordStockMovement(
  db: Db,
  owner: SessionUser,
  input: StockMovementInput,
  now = Date.now(),
): Promise<{ product: PublicProduct; movement: PublicStockMovement }> {
  const product = await findProduct(db, owner.storeId, input.productId);
  const fields: Record<string, string> = {};
  if (input.kind !== "purchase" && input.kind !== "adjustment")
    fields.kind = "Jenis mutasi tidak dikenal.";
  if (!Number.isInteger(input.qty) || input.qty === 0)
    fields.qty = "Jumlah harus bilangan bulat dan tidak boleh nol.";
  if (input.kind === "purchase" && input.qty < 0) fields.qty = "Stok masuk harus lebih dari nol.";
  const reason = input.reason?.trim() ? input.reason.trim() : null;
  if (input.kind === "adjustment" && !reason) fields.reason = "Alasan penyesuaian wajib diisi.";
  const costIdr = input.costIdr ?? null;
  if (costIdr !== null && (!Number.isInteger(costIdr) || costIdr < 0))
    fields.costIdr = "Harga modal tidak boleh negatif.";
  if (Object.keys(fields).length > 0) throw validationError(fields);

  const stockAfter = product.stock + input.qty;
  if (stockAfter < 0)
    throw validationError({
      qty: `Stok tidak cukup untuk dikurangi sebanyak itu (stok sekarang ${product.stock}).`,
    });

  const movementId = crypto.randomUUID();
  const productPatch: Partial<Product> = { stock: stockAfter, updatedAt: now };
  if (input.kind === "purchase" && costIdr !== null) productPatch.costIdr = costIdr;
  await db.batch([
    db.update(products).set(productPatch).where(eq(products.id, product.id)),
    db.insert(stockMovements).values({
      id: movementId,
      storeId: owner.storeId,
      productId: product.id,
      kind: input.kind,
      qtyDelta: input.qty,
      stockAfter,
      costIdr: input.kind === "purchase" ? costIdr : null,
      reason,
      actorId: owner.id,
      createdAt: now,
    }),
    audit(
      db,
      owner.storeId,
      owner.id,
      input.kind === "purchase" ? "stock.purchase" : "stock.adjustment",
      { productId: product.id, qtyDelta: input.qty, stockAfter },
      now,
    ),
  ]);

  return {
    product: await getProduct(db, owner, product.id),
    movement: {
      id: movementId,
      productId: product.id,
      productName: product.name,
      kind: input.kind,
      qtyDelta: input.qty,
      stockAfter,
      costIdr: input.kind === "purchase" ? costIdr : null,
      reason,
      actorName: owner.name,
      createdAt: now,
    },
  };
}

/** Riwayat mutasi stok (terbaru dulu), opsional per produk. Baca: login. */
export async function listStockMovements(
  db: Db,
  user: SessionUser,
  options: { productId?: string; limit?: number } = {},
): Promise<PublicStockMovement[]> {
  const limit = Math.min(200, Math.max(1, options.limit ?? 50));
  const conditions = [eq(stockMovements.storeId, user.storeId)];
  if (options.productId) conditions.push(eq(stockMovements.productId, options.productId));
  const rows = await db
    .select({
      movement: stockMovements,
      productName: products.name,
      actorName: users.name,
    })
    .from(stockMovements)
    .innerJoin(products, eq(products.id, stockMovements.productId))
    .innerJoin(users, eq(users.id, stockMovements.actorId))
    .where(and(...conditions))
    .orderBy(desc(stockMovements.createdAt))
    .limit(limit);
  return rows.map((r) => ({
    id: r.movement.id,
    productId: r.movement.productId,
    productName: r.productName,
    kind: r.movement.kind,
    qtyDelta: r.movement.qtyDelta,
    stockAfter: r.movement.stockAfter,
    costIdr: r.movement.costIdr,
    reason: r.movement.reason,
    actorName: r.actorName,
    createdAt: r.movement.createdAt,
  }));
}

/* -------------------------------- Seed -------------------------------- */

/** US-006 / FR-11: seed hanya untuk toko berkatalog kosong. */
export async function seedCatalog(
  db: Db,
  owner: SessionUser,
  templateId: SeedTemplateId,
  now = Date.now(),
): Promise<{ template: SeedTemplateId; categories: number; products: number }> {
  const template = SEED_TEMPLATES[templateId];
  if (!template) throw validationError({ template: "Pilihan katalog contoh tidak dikenal." });
  const existing = await countProducts(db, owner);
  if (existing > 0)
    throw new AuthError(409, "Katalog sudah berisi produk. Seed hanya untuk katalog kosong.");

  const categoryNames = [...new Set(template.products.map((p) => p.category))];
  const existingCategories = await listCategories(db, owner);
  const categoryIdByName = new Map(existingCategories.map((c) => [c.name.toLowerCase(), c.id]));
  const statements: ReturnType<Db["insert"]>[] = [];
  let newCategories = 0;
  for (const name of categoryNames) {
    if (!categoryIdByName.has(name.toLowerCase())) {
      const id = crypto.randomUUID();
      categoryIdByName.set(name.toLowerCase(), id);
      newCategories++;
      statements.push(
        db.insert(categories).values({
          id,
          storeId: owner.storeId,
          name,
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
        }) as never,
      );
    }
  }
  for (const seed of template.products) {
    const productId = crypto.randomUUID();
    statements.push(
      db.insert(products).values({
        id: productId,
        storeId: owner.storeId,
        categoryId: categoryIdByName.get(seed.category.toLowerCase()) ?? null,
        name: seed.name,
        nameNormalized: normalizeName(seed.name),
        priceIdr: seed.priceIdr,
        costIdr: seed.costIdr,
        stock: seed.stock,
        lowStockThreshold: seed.lowStockThreshold,
        barcode: null,
        photoKey: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      }) as never,
      db.insert(stockMovements).values({
        id: crypto.randomUUID(),
        storeId: owner.storeId,
        productId,
        kind: "purchase",
        qtyDelta: seed.stock,
        stockAfter: seed.stock,
        costIdr: seed.costIdr,
        reason: "Stok awal katalog contoh",
        actorId: owner.id,
        createdAt: now,
      }) as never,
    );
  }
  statements.push(
    audit(
      db,
      owner.storeId,
      owner.id,
      "products.seed",
      { template: templateId, products: template.products.length },
      now,
    ) as never,
  );
  await db.batch(statements as never);
  return { template: templateId, categories: newCategories, products: template.products.length };
}
