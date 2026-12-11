"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { ListProductsResult, PublicCategory, PublicProduct } from "@/lib/catalog/service";
import { SEED_TEMPLATES, type SeedTemplateId } from "@/lib/catalog/seed-data";
import { ErrorBox } from "./ui";

const rupiah = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0,
});

async function api<T>(method: string, url: string, body?: Record<string, unknown>): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    fields?: Record<string, string>;
  };
  if (!res.ok) {
    const fieldText = data.fields ? Object.values(data.fields).join(" ") : "";
    throw new Error(fieldText || data.error || "Terjadi kesalahan. Coba lagi.");
  }
  return data as T;
}

/** Kompres foto di klien jadi WebP maks 800px supaya unggahan ringan. */
async function compressPhoto(file: File): Promise<File> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 800 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/webp", 0.82),
    );
    if (!blob) return file;
    return new File([blob], "foto-produk.webp", { type: "image/webp" });
  } catch {
    return file;
  }
}

function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-5 dark:bg-zinc-900 sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-xl hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

const inputClass =
  "min-h-11 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-base outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/30 dark:border-zinc-700 dark:bg-zinc-900";
const labelClass = "mb-1 block text-sm font-medium";
const primaryBtn =
  "min-h-11 rounded-lg bg-emerald-700 px-4 py-2 font-semibold text-white hover:bg-emerald-800 disabled:opacity-60";
const ghostBtn =
  "min-h-11 rounded-lg border border-zinc-300 px-3 py-2 text-sm font-medium hover:bg-zinc-100 disabled:opacity-60 dark:border-zinc-700 dark:hover:bg-zinc-800";

type Dialog =
  | { kind: "product"; product: PublicProduct | null }
  | { kind: "stock"; product: PublicProduct }
  | { kind: "seed" }
  | { kind: "categories" }
  | { kind: "delete"; product: PublicProduct }
  | null;

export function ProductsManager({
  initial,
  initialCategories,
  isOwner,
}: {
  initial: ListProductsResult;
  initialCategories: PublicCategory[];
  isOwner: boolean;
}) {
  const [data, setData] = useState(initial);
  const [categories, setCategories] = useState(initialCategories);
  const [q, setQ] = useState("");
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [lowOnly, setLowOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const firstRun = useRef(true);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: "24" });
      if (q.trim()) params.set("q", q.trim());
      if (categoryId) params.set("categoryId", categoryId);
      if (lowOnly) params.set("lowStock", "1");
      const [products, cats] = await Promise.all([
        api<ListProductsResult>("GET", `/api/products?${params}`),
        api<{ categories: PublicCategory[] }>("GET", "/api/categories"),
      ]);
      setData(products);
      setCategories(cats.categories);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memuat produk.");
    } finally {
      setLoading(false);
    }
  }, [q, categoryId, lowOnly, page]);

  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    const timer = setTimeout(() => void reload(), 300);
    return () => clearTimeout(timer);
  }, [reload]);

  async function run(action: () => Promise<string>) {
    setError(null);
    setNotice(null);
    try {
      const message = await action();
      setNotice(message);
      setDialog(null);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Terjadi kesalahan. Coba lagi.");
    }
  }

  const catalogEmpty = data.total === 0 && !q && !categoryId && !lowOnly;

  return (
    <div className="space-y-4">
      <ErrorBox message={error} />
      {notice && (
        <p className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-100">
          {notice}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
          placeholder="Cari produk atau barcode…"
          aria-label="Cari produk"
          className={`${inputClass} min-w-48 flex-1`}
        />
        <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-zinc-300 px-3 py-2 text-sm font-medium dark:border-zinc-700">
          <input
            type="checkbox"
            checked={lowOnly}
            onChange={(e) => {
              setLowOnly(e.target.checked);
              setPage(1);
            }}
            className="h-5 w-5 accent-emerald-700"
          />
          Stok menipis
        </label>
        {isOwner && (
          <>
            <button
              type="button"
              className={ghostBtn}
              onClick={() => setDialog({ kind: "categories" })}
            >
              Kategori
            </button>
            <button
              type="button"
              className={primaryBtn}
              onClick={() => setDialog({ kind: "product", product: null })}
            >
              + Tambah produk
            </button>
          </>
        )}
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Saring kategori">
        <button
          type="button"
          onClick={() => {
            setCategoryId(null);
            setPage(1);
          }}
          className={`min-h-11 rounded-full px-4 py-2 text-sm font-medium ${
            categoryId === null
              ? "bg-emerald-700 text-white"
              : "border border-zinc-300 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
          }`}
        >
          Semua
        </button>
        {categories.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => {
              setCategoryId(c.id);
              setPage(1);
            }}
            className={`min-h-11 rounded-full px-4 py-2 text-sm font-medium ${
              categoryId === c.id
                ? "bg-emerald-700 text-white"
                : "border border-zinc-300 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
            }`}
          >
            {c.name} ({c.productCount})
          </button>
        ))}
      </div>

      {catalogEmpty ? (
        <section className="rounded-2xl border border-dashed border-zinc-300 bg-white p-6 text-center dark:border-zinc-700 dark:bg-zinc-900">
          <h2 className="font-semibold">Katalog masih kosong</h2>
          <p className="mx-auto mt-2 max-w-prose text-sm text-zinc-600 dark:text-zinc-400">
            {isOwner
              ? "Tambah produk pertama Anda, atau isi katalog contoh sekali klik supaya bisa langsung mencoba."
              : "Pemilik belum menambahkan produk. Produk akan muncul di sini setelah ditambahkan."}
          </p>
          {isOwner && (
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <button
                type="button"
                className={primaryBtn}
                onClick={() => setDialog({ kind: "seed" })}
              >
                Isi katalog contoh
              </button>
              <button
                type="button"
                className={ghostBtn}
                onClick={() => setDialog({ kind: "product", product: null })}
              >
                Tambah produk manual
              </button>
            </div>
          )}
        </section>
      ) : data.products.length === 0 ? (
        <p className="rounded-2xl border border-zinc-200 bg-white p-6 text-center text-sm text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
          Tidak ada produk yang cocok dengan pencarian/saringan ini.
        </p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {data.products.map((p) => (
            <li
              key={p.id}
              className="flex gap-3 rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900"
            >
              {p.photoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={p.photoUrl}
                  alt={`Foto ${p.name}`}
                  className="h-16 w-16 shrink-0 rounded-xl object-cover"
                />
              ) : (
                <div
                  aria-hidden
                  className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-xl font-bold text-zinc-400 dark:bg-zinc-800"
                >
                  {p.name.slice(0, 1).toUpperCase()}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{p.name}</p>
                <p className="text-sm text-zinc-600 dark:text-zinc-400">
                  {p.categoryName ?? "Tanpa kategori"}
                  {p.barcode ? ` · ${p.barcode}` : ""}
                </p>
                <p className="mt-1 font-bold text-emerald-700 dark:text-emerald-400">
                  {rupiah.format(p.priceIdr)}
                </p>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-sm">
                  <span>Stok {p.stock}</span>
                  {p.stock === 0 ? (
                    <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-800 dark:bg-red-950 dark:text-red-200">
                      Stok habis
                    </span>
                  ) : p.isLowStock ? (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900 dark:bg-amber-950 dark:text-amber-200">
                      Stok menipis
                    </span>
                  ) : null}
                </p>
                {isOwner && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      className={ghostBtn}
                      onClick={() => setDialog({ kind: "stock", product: p })}
                    >
                      Stok
                    </button>
                    <button
                      type="button"
                      className={ghostBtn}
                      onClick={() => setDialog({ kind: "product", product: p })}
                    >
                      Ubah
                    </button>
                    <button
                      type="button"
                      className={ghostBtn}
                      onClick={() => setDialog({ kind: "delete", product: p })}
                    >
                      Hapus
                    </button>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {data.totalPages > 1 && (
        <nav className="flex items-center justify-center gap-3" aria-label="Halaman produk">
          <button
            type="button"
            className={ghostBtn}
            disabled={page <= 1 || loading}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            Sebelumnya
          </button>
          <span className="text-sm">
            Halaman {data.page} dari {data.totalPages} · {data.total} produk
          </span>
          <button
            type="button"
            className={ghostBtn}
            disabled={page >= data.totalPages || loading}
            onClick={() => setPage((p) => p + 1)}
          >
            Berikutnya
          </button>
        </nav>
      )}
      {loading && <p className="text-center text-sm text-zinc-500">Memuat…</p>}

      {dialog?.kind === "product" && (
        <ProductDialog
          product={dialog.product}
          categories={categories}
          onClose={() => setDialog(null)}
          onSave={(input, photoFile) =>
            run(async () => {
              let photoKey = input.photoKey;
              let photoWarning = "";
              if (photoFile) {
                try {
                  const compressed = await compressPhoto(photoFile);
                  const form = new FormData();
                  form.set("file", compressed);
                  const res = await fetch("/api/uploads", { method: "POST", body: form });
                  const uploaded = (await res.json().catch(() => ({}))) as {
                    photoKey?: string;
                    error?: string;
                  };
                  if (!res.ok || !uploaded.photoKey)
                    throw new Error(uploaded.error ?? "Unggah foto gagal.");
                  photoKey = uploaded.photoKey;
                } catch {
                  // US-004: gagal unggah tidak menggagalkan penyimpanan produk.
                  photoWarning = " Foto gagal diunggah, produk tetap tersimpan tanpa foto baru.";
                }
              }
              if (dialog.product) {
                await api("PATCH", `/api/products/${dialog.product.id}`, { ...input, photoKey });
                return `Produk ${input.name} diperbarui.${photoWarning}`;
              }
              await api("POST", "/api/products", { ...input, photoKey });
              return `Produk ${input.name} ditambahkan.${photoWarning}`;
            })
          }
        />
      )}

      {dialog?.kind === "stock" && (
        <StockDialog
          product={dialog.product}
          onClose={() => setDialog(null)}
          onSave={(body) =>
            run(async () => {
              await api("POST", "/api/stock/movements", body);
              return body.kind === "purchase"
                ? `Stok masuk ${dialog.product.name} tercatat.`
                : `Penyesuaian stok ${dialog.product.name} tercatat.`;
            })
          }
        />
      )}

      {dialog?.kind === "seed" && (
        <Modal title="Isi katalog contoh" onClose={() => setDialog(null)}>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Pilih jenis usaha. Produk contoh bisa diubah/dihapus seperti produk biasa. Seed hanya
            tersedia saat katalog kosong.
          </p>
          <div className="mt-4 space-y-2">
            {(Object.keys(SEED_TEMPLATES) as SeedTemplateId[]).map((id) => (
              <button
                key={id}
                type="button"
                className="w-full rounded-xl border border-zinc-300 p-4 text-left hover:border-emerald-600 hover:bg-emerald-50 dark:border-zinc-700 dark:hover:bg-emerald-950"
                onClick={() =>
                  void run(async () => {
                    const result = await api<{ products: number }>("POST", "/api/products/seed", {
                      template: id,
                    });
                    return `Katalog contoh ${SEED_TEMPLATES[id].label} terisi: ${result.products} produk.`;
                  })
                }
              >
                <span className="font-semibold">{SEED_TEMPLATES[id].label}</span>
                <span className="mt-1 block text-sm text-zinc-600 dark:text-zinc-400">
                  {SEED_TEMPLATES[id].description} ({SEED_TEMPLATES[id].products.length} produk)
                </span>
              </button>
            ))}
          </div>
        </Modal>
      )}

      {dialog?.kind === "categories" && (
        <CategoriesDialog
          categories={categories}
          onClose={() => setDialog(null)}
          onChanged={() => void reload()}
          setError={setError}
        />
      )}

      {dialog?.kind === "delete" && (
        <Modal title="Hapus produk?" onClose={() => setDialog(null)}>
          <p className="text-sm">
            <strong>{dialog.product.name}</strong> akan hilang dari katalog. Riwayat stok dan
            transaksinya tetap tersimpan.
          </p>
          <div className="mt-5 flex gap-2">
            <button type="button" className={ghostBtn} onClick={() => setDialog(null)}>
              Batal
            </button>
            <button
              type="button"
              className="min-h-11 rounded-lg bg-red-700 px-4 py-2 font-semibold text-white hover:bg-red-800"
              onClick={() =>
                void run(async () => {
                  await api("DELETE", `/api/products/${dialog.product.id}`);
                  return `Produk ${dialog.product.name} dihapus dari katalog.`;
                })
              }
            >
              Ya, hapus
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

interface ProductFormInput {
  name: string;
  categoryId: string | null;
  priceIdr: number;
  costIdr: number;
  lowStockThreshold: number;
  barcode: string | null;
  photoKey: string | null;
  initialStock?: number;
}

function ProductDialog({
  product,
  categories,
  onClose,
  onSave,
}: {
  product: PublicProduct | null;
  categories: PublicCategory[];
  onClose: () => void;
  onSave: (input: ProductFormInput, photoFile: File | null) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={product ? "Ubah produk" : "Tambah produk"} onClose={onClose}>
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          const photo = form.get("photo");
          setBusy(true);
          void onSave(
            {
              name: String(form.get("name") ?? ""),
              categoryId: String(form.get("categoryId") ?? "") || null,
              priceIdr: Number(form.get("priceIdr")),
              costIdr: Number(form.get("costIdr") || 0),
              lowStockThreshold: Number(form.get("lowStockThreshold") || 5),
              barcode: String(form.get("barcode") ?? "") || null,
              photoKey: product?.photoKey ?? null,
              initialStock: product ? undefined : Number(form.get("initialStock") || 0),
            },
            photo instanceof File && photo.size > 0 ? photo : null,
          ).finally(() => setBusy(false));
        }}
      >
        <div>
          <label htmlFor="p-name" className={labelClass}>
            Nama produk
          </label>
          <input
            id="p-name"
            name="name"
            required
            defaultValue={product?.name ?? ""}
            className={inputClass}
            placeholder="Indomie Goreng"
          />
        </div>
        <div>
          <label htmlFor="p-category" className={labelClass}>
            Kategori
          </label>
          <select
            id="p-category"
            name="categoryId"
            defaultValue={product?.categoryId ?? ""}
            className={inputClass}
          >
            <option value="">Tanpa kategori</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="p-price" className={labelClass}>
              Harga jual (Rp)
            </label>
            <input
              id="p-price"
              name="priceIdr"
              type="number"
              min={0}
              step={1}
              required
              defaultValue={product?.priceIdr ?? ""}
              className={inputClass}
              inputMode="numeric"
            />
          </div>
          <div>
            <label htmlFor="p-cost" className={labelClass}>
              Harga modal (Rp)
            </label>
            <input
              id="p-cost"
              name="costIdr"
              type="number"
              min={0}
              step={1}
              defaultValue={product?.costIdr ?? 0}
              className={inputClass}
              inputMode="numeric"
            />
          </div>
          {!product && (
            <div>
              <label htmlFor="p-stock" className={labelClass}>
                Stok awal
              </label>
              <input
                id="p-stock"
                name="initialStock"
                type="number"
                min={0}
                step={1}
                defaultValue={0}
                className={inputClass}
                inputMode="numeric"
              />
            </div>
          )}
          <div>
            <label htmlFor="p-threshold" className={labelClass}>
              Ambang stok menipis
            </label>
            <input
              id="p-threshold"
              name="lowStockThreshold"
              type="number"
              min={0}
              step={1}
              defaultValue={product?.lowStockThreshold ?? 5}
              className={inputClass}
              inputMode="numeric"
            />
          </div>
        </div>
        <div>
          <label htmlFor="p-barcode" className={labelClass}>
            Barcode (opsional)
          </label>
          <input
            id="p-barcode"
            name="barcode"
            defaultValue={product?.barcode ?? ""}
            className={inputClass}
            placeholder="899886620001"
          />
        </div>
        <div>
          <label htmlFor="p-photo" className={labelClass}>
            Foto produk (opsional, dikompres otomatis)
          </label>
          <input
            id="p-photo"
            name="photo"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className={inputClass}
          />
          {product?.photoUrl && (
            <p className="mt-1 text-sm text-zinc-500">
              Sudah ada foto; pilih berkas untuk mengganti.
            </p>
          )}
        </div>
        <div className="flex gap-2">
          <button type="button" className={ghostBtn} onClick={onClose}>
            Batal
          </button>
          <button type="submit" disabled={busy} className={`${primaryBtn} flex-1`}>
            {busy ? "Menyimpan…" : product ? "Simpan perubahan" : "Tambah produk"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function StockDialog({
  product,
  onClose,
  onSave,
}: {
  product: PublicProduct;
  onClose: () => void;
  onSave: (body: Record<string, unknown>) => Promise<void>;
}) {
  const [kind, setKind] = useState<"purchase" | "adjustment">("purchase");
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={`Stok — ${product.name}`} onClose={onClose}>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        Stok sekarang <strong>{product.stock}</strong>. Setiap perubahan tercatat di riwayat dan
        tidak bisa diubah; koreksi lewat mutasi baru.
      </p>
      <div className="mt-4 grid grid-cols-2 gap-2" role="tablist" aria-label="Jenis mutasi stok">
        <button
          type="button"
          role="tab"
          aria-selected={kind === "purchase"}
          onClick={() => setKind("purchase")}
          className={`min-h-11 rounded-lg px-3 py-2 font-medium ${kind === "purchase" ? "bg-emerald-700 text-white" : "border border-zinc-300 dark:border-zinc-700"}`}
        >
          Stok masuk
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={kind === "adjustment"}
          onClick={() => setKind("adjustment")}
          className={`min-h-11 rounded-lg px-3 py-2 font-medium ${kind === "adjustment" ? "bg-emerald-700 text-white" : "border border-zinc-300 dark:border-zinc-700"}`}
        >
          Penyesuaian
        </button>
      </div>
      <form
        className="mt-4 grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          setBusy(true);
          void onSave({
            productId: product.id,
            kind,
            qty: Number(form.get("qty")),
            costIdr:
              kind === "purchase" && form.get("costIdr") ? Number(form.get("costIdr")) : null,
            reason: String(form.get("reason") ?? "") || null,
          }).finally(() => setBusy(false));
        }}
      >
        <div>
          <label htmlFor="s-qty" className={labelClass}>
            {kind === "purchase" ? "Jumlah masuk" : "Selisih (+ tambah / − kurang)"}
          </label>
          <input
            id="s-qty"
            name="qty"
            type="number"
            step={1}
            required
            min={kind === "purchase" ? 1 : undefined}
            className={inputClass}
            inputMode="numeric"
            placeholder={kind === "purchase" ? "20" : "-2"}
          />
        </div>
        {kind === "purchase" ? (
          <div>
            <label htmlFor="s-cost" className={labelClass}>
              Harga modal per unit (Rp, opsional)
            </label>
            <input
              id="s-cost"
              name="costIdr"
              type="number"
              min={0}
              step={1}
              defaultValue={product.costIdr || ""}
              className={inputClass}
              inputMode="numeric"
            />
            <p className="mt-1 text-sm text-zinc-500">Menjadi harga modal terakhir produk.</p>
          </div>
        ) : (
          <div>
            <label htmlFor="s-reason" className={labelClass}>
              Alasan penyesuaian (wajib)
            </label>
            <input
              id="s-reason"
              name="reason"
              required
              className={inputClass}
              placeholder="Botol pecah / salah hitung"
            />
          </div>
        )}
        <div className="flex gap-2">
          <button type="button" className={ghostBtn} onClick={onClose}>
            Batal
          </button>
          <button type="submit" disabled={busy} className={`${primaryBtn} flex-1`}>
            {busy ? "Menyimpan…" : "Catat mutasi"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function CategoriesDialog({
  categories,
  onClose,
  onChanged,
  setError,
}: {
  categories: PublicCategory[];
  onClose: () => void;
  onChanged: () => void;
  setError: (message: string | null) => void;
}) {
  const [busy, setBusy] = useState(false);
  async function act(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Terjadi kesalahan. Coba lagi.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="Kelola kategori" onClose={onClose}>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          const target = e.currentTarget;
          void act(async () => {
            await api("POST", "/api/categories", { name: String(form.get("name") ?? "") });
            target.reset();
          });
        }}
      >
        <input
          name="name"
          required
          placeholder="Nama kategori baru"
          aria-label="Nama kategori baru"
          className={inputClass}
        />
        <button type="submit" disabled={busy} className={primaryBtn}>
          Tambah
        </button>
      </form>
      {categories.length === 0 ? (
        <p className="mt-4 text-sm text-zinc-500">Belum ada kategori.</p>
      ) : (
        <ul className="mt-4 divide-y divide-zinc-200 dark:divide-zinc-800">
          {categories.map((c) => (
            <li key={c.id} className="flex items-center gap-2 py-2">
              <span className="min-w-0 flex-1 truncate font-medium">
                {c.name} <span className="text-sm text-zinc-500">({c.productCount} produk)</span>
              </span>
              <button
                type="button"
                disabled={busy}
                className={ghostBtn}
                onClick={() => {
                  const name = window.prompt("Nama baru kategori:", c.name);
                  if (name)
                    void act(() =>
                      api("PATCH", `/api/categories/${c.id}`, { name }).then(() => undefined),
                    );
                }}
              >
                Ubah nama
              </button>
              <button
                type="button"
                disabled={busy}
                className={ghostBtn}
                onClick={() => {
                  if (window.confirm(`Hapus kategori ${c.name}? Produknya tidak ikut terhapus.`))
                    void act(() => api("DELETE", `/api/categories/${c.id}`).then(() => undefined));
                }}
              >
                Hapus
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
