"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { ListProductsResult, PublicCategory, PublicProduct } from "@/lib/catalog/service";
import type { PublicSale, PublicShift, StoreSettings } from "@/lib/pos/service";
import { ErrorBox } from "./ui";

const rupiah = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0,
});
const fmt = (n: number) => rupiah.format(n);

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

const inputClass =
  "min-h-11 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-base outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/30 dark:border-zinc-700 dark:bg-zinc-900";
const labelClass = "mb-1 block text-sm font-medium";
const primaryBtn =
  "min-h-11 rounded-lg bg-emerald-700 px-4 py-2 font-semibold text-white hover:bg-emerald-800 disabled:opacity-60";
const ghostBtn =
  "min-h-11 rounded-lg border border-zinc-300 px-3 py-2 text-sm font-medium hover:bg-zinc-100 disabled:opacity-60 dark:border-zinc-700 dark:hover:bg-zinc-800";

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
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4"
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

interface CartItem {
  productId: string;
  name: string;
  priceIdr: number;
  stock: number;
  qty: number;
}

type PayMode = "cash" | "qris" | "transfer" | "split";
const DENOMINATIONS = [100000, 50000, 20000, 10000, 5000, 2000, 1000, 500, 200, 100];

export function KasirManager({
  initialProducts,
  initialCategories,
  initialShift,
  settings,
  isOwner,
  cartStorageKey,
}: {
  initialProducts: ListProductsResult;
  initialCategories: PublicCategory[];
  initialShift: PublicShift | null;
  settings: StoreSettings;
  isOwner: boolean;
  cartStorageKey: string;
}) {
  const [products, setProducts] = useState(initialProducts.products);
  const [categories] = useState(initialCategories);
  const [q, setQ] = useState("");
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [shift, setShift] = useState<PublicShift | null>(initialShift);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [discount, setDiscount] = useState(0);
  const [approvalId, setApprovalId] = useState("");
  const [approvalPassword, setApprovalPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<"pay" | "close-shift" | "cash" | null>(null);
  const [receipt, setReceipt] = useState<PublicSale | null>(null);
  const [openingCash, setOpeningCash] = useState(0);
  const clientTxnId = useRef<string>(crypto.randomUUID());
  const firstSearch = useRef(true);

  // Keranjang tersimpan lokal melewati muat ulang (FR-15).
  useEffect(() => {
    try {
      const raw = localStorage.getItem(cartStorageKey);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- memuat keranjang lokal sekali saat mount
      if (raw) setCart(JSON.parse(raw) as CartItem[]);
    } catch {
      // keranjang rusak diabaikan, mulai kosong
    }
  }, [cartStorageKey]);
  useEffect(() => {
    try {
      localStorage.setItem(cartStorageKey, JSON.stringify(cart));
    } catch {
      // penyimpanan penuh/ditolak: keranjang tetap jalan di memori
    }
  }, [cart, cartStorageKey]);

  const reloadProducts = useCallback(async () => {
    const params = new URLSearchParams({ page: "1", pageSize: "48" });
    if (q.trim()) params.set("q", q.trim());
    if (categoryId) params.set("categoryId", categoryId);
    const result = await api<ListProductsResult>("GET", `/api/products?${params}`);
    setProducts(result.products);
  }, [q, categoryId]);

  useEffect(() => {
    if (firstSearch.current) {
      firstSearch.current = false;
      return;
    }
    const timer = setTimeout(() => void reloadProducts().catch(() => undefined), 300);
    return () => clearTimeout(timer);
  }, [reloadProducts]);

  const subtotal = cart.reduce((sum, item) => sum + item.priceIdr * item.qty, 0);
  const total = Math.max(0, subtotal - discount);
  const needsApproval = !isOwner && discount > settings.cashierDiscountLimitIdr;

  function addToCart(product: PublicProduct) {
    setError(null);
    setCart((prev) => {
      const existing = prev.find((i) => i.productId === product.id);
      if (existing) {
        if (existing.qty >= product.stock) {
          setError(`Stok ${product.name} hanya ${product.stock}.`);
          return prev;
        }
        return prev.map((i) =>
          i.productId === product.id ? { ...i, qty: i.qty + 1, stock: product.stock } : i,
        );
      }
      if (product.stock <= 0) {
        setError(`Stok ${product.name} habis.`);
        return prev;
      }
      return [
        ...prev,
        {
          productId: product.id,
          name: product.name,
          priceIdr: product.priceIdr,
          stock: product.stock,
          qty: 1,
        },
      ];
    });
  }

  function setQty(productId: string, qty: number) {
    setCart((prev) =>
      prev
        .map((i) => (i.productId === productId ? { ...i, qty: Math.min(qty, i.stock) } : i))
        .filter((i) => i.qty > 0),
    );
  }

  async function openShift() {
    setBusy(true);
    setError(null);
    try {
      const result = await api<{ shift: PublicShift }>("POST", "/api/shifts/open", {
        openingCashIdr: openingCash,
      });
      setShift(result.shift);
      setNotice("Shift terbuka. Selamat berjualan!");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal membuka shift.");
    } finally {
      setBusy(false);
    }
  }

  if (!shift && !receipt) {
    return (
      <div className="mx-auto max-w-md rounded-2xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
        <h2 className="text-lg font-bold">Buka shift dulu</h2>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          Transaksi hanya bisa dibuat saat shift terbuka, supaya kas di laci bisa
          dipertanggungjawabkan.
        </p>
        <div className="mt-4 space-y-3">
          <ErrorBox message={error} />
          <div>
            <label htmlFor="opening-cash" className={labelClass}>
              Modal awal kas (Rp)
            </label>
            <input
              id="opening-cash"
              type="number"
              min={0}
              inputMode="numeric"
              className={inputClass}
              value={openingCash || ""}
              onChange={(e) => setOpeningCash(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
            />
          </div>
          <button type="button" className={`${primaryBtn} w-full`} disabled={busy} onClick={openShift}>
            {busy ? "Membuka…" : "Buka shift"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className={receipt ? "no-print" : undefined}>
        {shift && (
          <section className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
            <div className="min-w-0 flex-1 text-sm">
              <p className="font-semibold">
                Shift terbuka · {shift.cashierName} · {shift.salesCount} transaksi (
                {fmt(shift.salesTotalIdr)})
              </p>
              <p className="text-zinc-600 dark:text-zinc-400">
                Kas diharapkan di laci: <strong>{fmt(shift.expectedCashIdr)}</strong> (modal{" "}
                {fmt(shift.openingCashIdr)} + tunai {fmt(shift.cashSalesIdr)} + masuk{" "}
                {fmt(shift.cashInIdr)} − keluar {fmt(shift.cashOutIdr)})
              </p>
            </div>
            <button type="button" className={ghostBtn} onClick={() => setDialog("cash")}>
              Kas masuk/keluar
            </button>
            <button type="button" className={ghostBtn} onClick={() => setDialog("close-shift")}>
              Tutup shift
            </button>
          </section>
        )}

        {notice && (
          <p className="mb-4 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
            {notice}
          </p>
        )}
        <div className="mb-4">
          <ErrorBox message={error} />
        </div>

        <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
          <section aria-label="Produk">
            <input
              type="search"
              aria-label="Cari produk"
              placeholder="Cari produk atau barcode…"
              className={inputClass}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setCategoryId(null)}
                className={`min-h-11 rounded-full px-4 py-2 text-sm font-medium ${
                  categoryId === null
                    ? "bg-emerald-700 text-white"
                    : "border border-zinc-300 dark:border-zinc-700"
                }`}
              >
                Semua
              </button>
              {categories.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCategoryId(c.id)}
                  className={`min-h-11 rounded-full px-4 py-2 text-sm font-medium ${
                    categoryId === c.id
                      ? "bg-emerald-700 text-white"
                      : "border border-zinc-300 dark:border-zinc-700"
                  }`}
                >
                  {c.name}
                </button>
              ))}
            </div>
            {products.length === 0 ? (
              <p className="mt-6 text-sm text-zinc-600 dark:text-zinc-400">
                Tidak ada produk yang cocok. Coba kata lain, atau periksa katalog di menu Produk.
              </p>
            ) : (
              <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {products.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      disabled={p.stock <= 0}
                      onClick={() => addToCart(p)}
                      className="flex min-h-24 w-full flex-col items-start gap-1 rounded-2xl border border-zinc-200 bg-white p-3 text-left hover:border-emerald-600 disabled:opacity-50 dark:border-zinc-800 dark:bg-zinc-900"
                    >
                      <span className="line-clamp-2 font-medium">{p.name}</span>
                      <span className="font-bold text-emerald-700 dark:text-emerald-400">
                        {fmt(p.priceIdr)}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                          p.stock <= 0
                            ? "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200"
                            : p.isLowStock
                              ? "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200"
                              : "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
                        }`}
                      >
                        {p.stock <= 0 ? "Stok habis" : `Stok ${p.stock}`}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section
            aria-label="Keranjang"
            className="h-fit rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900"
          >
            <h2 className="font-bold">Keranjang</h2>
            {cart.length === 0 ? (
              <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
                Ketuk produk untuk menambahkannya ke keranjang.
              </p>
            ) : (
              <ul className="mt-3 space-y-3">
                {cart.map((item) => (
                  <li key={item.productId} className="flex items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{item.name}</p>
                      <p className="text-sm text-zinc-600 dark:text-zinc-400">
                        {fmt(item.priceIdr)} × {item.qty} = {fmt(item.priceIdr * item.qty)}
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label={`Kurangi ${item.name}`}
                      className="flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-zinc-300 text-lg dark:border-zinc-700"
                      onClick={() => setQty(item.productId, item.qty - 1)}
                    >
                      −
                    </button>
                    <span className="w-8 text-center font-semibold">{item.qty}</span>
                    <button
                      type="button"
                      aria-label={`Tambah ${item.name}`}
                      className="flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-zinc-300 text-lg dark:border-zinc-700"
                      onClick={() => setQty(item.productId, item.qty + 1)}
                    >
                      +
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-4 space-y-2 border-t border-zinc-200 pt-4 dark:border-zinc-800">
              <div className="flex justify-between text-sm">
                <span>Subtotal</span>
                <span>{fmt(subtotal)}</span>
              </div>
              <div>
                <label htmlFor="discount" className={labelClass}>
                  Diskon (Rp)
                  {!isOwner && ` — batas kasir ${fmt(settings.cashierDiscountLimitIdr)}`}
                </label>
                <input
                  id="discount"
                  type="number"
                  min={0}
                  inputMode="numeric"
                  className={inputClass}
                  value={discount || ""}
                  onChange={(e) =>
                    setDiscount(Math.max(0, Math.floor(Number(e.target.value) || 0)))
                  }
                />
              </div>
              {needsApproval && (
                <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 dark:border-amber-900 dark:bg-amber-950">
                  <p className="text-sm font-medium">
                    Diskon di atas batas kasir: minta pemilik menyetujui dengan akunnya.
                  </p>
                  <input
                    aria-label="Email pemilik"
                    placeholder="Email pemilik"
                    autoComplete="username"
                    className={inputClass}
                    value={approvalId}
                    onChange={(e) => setApprovalId(e.target.value)}
                  />
                  <input
                    aria-label="Password pemilik"
                    type="password"
                    placeholder="Password pemilik"
                    autoComplete="current-password"
                    className={inputClass}
                    value={approvalPassword}
                    onChange={(e) => setApprovalPassword(e.target.value)}
                  />
                </div>
              )}
              <div className="flex justify-between text-lg font-bold">
                <span>Total</span>
                <span>{fmt(total)}</span>
              </div>
              <button
                type="button"
                className={`${primaryBtn} w-full`}
                disabled={cart.length === 0 || discount > subtotal}
                onClick={() => {
                  setError(null);
                  setDialog("pay");
                }}
              >
                Bayar {fmt(total)}
              </button>
              {cart.length > 0 && (
                <button
                  type="button"
                  className={`${ghostBtn} w-full`}
                  onClick={() => {
                    setCart([]);
                    setDiscount(0);
                  }}
                >
                  Kosongkan keranjang
                </button>
              )}
            </div>
          </section>
        </div>
      </div>

      {dialog === "pay" && (
        <PayDialog
          total={total}
          qrisPhotoUrl={settings.qrisPhotoUrl}
          onClose={() => setDialog(null)}
          onPay={async (payments) => {
            const result = await api<{ sale: PublicSale }>("POST", "/api/sales", {
              clientTxnId: clientTxnId.current,
              items: cart.map((i) => ({ productId: i.productId, qty: i.qty })),
              discountIdr: discount,
              clientTotalIdr: total,
              payments,
              approval: needsApproval
                ? { identifier: approvalId, password: approvalPassword }
                : null,
            });
            clientTxnId.current = crypto.randomUUID();
            setCart([]);
            setDiscount(0);
            setApprovalPassword("");
            setDialog(null);
            setReceipt(result.sale);
            setNotice(`Transaksi ${result.sale.receiptNo} selesai.`);
            const [shiftResult] = await Promise.all([
              api<{ shift: PublicShift | null }>("GET", "/api/shifts/current"),
              reloadProducts(),
            ]);
            setShift(shiftResult.shift);
          }}
        />
      )}
      {dialog === "cash" && shift && (
        <CashDialog
          onClose={() => setDialog(null)}
          onDone={(next) => {
            setShift(next);
            setDialog(null);
            setNotice("Kas tercatat.");
          }}
        />
      )}
      {dialog === "close-shift" && shift && (
        <CloseShiftDialog
          shift={shift}
          onClose={() => setDialog(null)}
          onDone={(closed) => {
            setShift(null);
            setDialog(null);
            setNotice(
              `Shift ditutup. Kas diharapkan ${fmt(closed.expectedCashIdr)}, fisik ${fmt(closed.countedCashIdr ?? 0)}, selisih ${fmt(closed.varianceIdr ?? 0)}.`,
            );
          }}
        />
      )}
      {receipt && <Receipt sale={receipt} onClose={() => setReceipt(null)} />}
    </>
  );
}

function PayDialog({
  total,
  qrisPhotoUrl,
  onClose,
  onPay,
}: {
  total: number;
  qrisPhotoUrl: string | null;
  onClose: () => void;
  onPay: (
    payments: { method: string; amountIdr: number; tenderedIdr?: number }[],
  ) => Promise<void>;
}) {
  const [mode, setMode] = useState<PayMode>("cash");
  const [tendered, setTendered] = useState(total);
  const [splitCash, setSplitCash] = useState(0);
  const [splitQris, setSplitQris] = useState(0);
  const [splitTransfer, setSplitTransfer] = useState(0);
  const [splitTendered, setSplitTendered] = useState(0);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const splitTotal = splitCash + splitQris + splitTransfer;
  const splitDiff = total - splitTotal;

  async function submit() {
    setError(null);
    let payments: { method: string; amountIdr: number; tenderedIdr?: number }[] = [];
    if (total === 0) {
      payments = [];
    } else if (mode === "cash") {
      if (tendered < total) {
        setError(`Uang diterima kurang ${fmt(total - tendered)}.`);
        return;
      }
      payments = [{ method: "cash", amountIdr: total, tenderedIdr: tendered }];
    } else if (mode === "qris" || mode === "transfer") {
      if (!confirmed) {
        setError("Tandai dulu bahwa bukti pembayaran sudah dilihat.");
        return;
      }
      payments = [{ method: mode, amountIdr: total }];
    } else {
      if (splitDiff !== 0) {
        setError(
          splitDiff > 0
            ? `Split masih kurang ${fmt(splitDiff)} dari total.`
            : `Split lebih ${fmt(-splitDiff)} dari total.`,
        );
        return;
      }
      if (splitCash > 0 && splitTendered > 0 && splitTendered < splitCash) {
        setError(`Uang tunai diterima kurang ${fmt(splitCash - splitTendered)}.`);
        return;
      }
      payments = [
        { method: "cash", amountIdr: splitCash, tenderedIdr: splitTendered || splitCash },
        { method: "qris", amountIdr: splitQris },
        { method: "transfer", amountIdr: splitTransfer },
      ].filter((p) => p.amountIdr > 0);
    }
    setBusy(true);
    try {
      await onPay(payments);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Pembayaran gagal. Coba lagi.");
    } finally {
      setBusy(false);
    }
  }

  const modes: { id: PayMode; label: string }[] = [
    { id: "cash", label: "Tunai" },
    { id: "qris", label: "QRIS" },
    { id: "transfer", label: "Transfer" },
    { id: "split", label: "Split" },
  ];

  return (
    <Modal title={`Bayar ${fmt(total)}`} onClose={onClose}>
      <div className="space-y-4">
        <ErrorBox message={error} />
        <div className="grid grid-cols-4 gap-2" role="tablist" aria-label="Metode pembayaran">
          {modes.map((m) => (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={mode === m.id}
              onClick={() => setMode(m.id)}
              className={`min-h-11 rounded-lg px-2 py-2 font-medium ${
                mode === m.id
                  ? "bg-emerald-700 text-white"
                  : "border border-zinc-300 dark:border-zinc-700"
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        {mode === "cash" && (
          <div>
            <label htmlFor="tendered" className={labelClass}>
              Uang diterima (Rp)
            </label>
            <input
              id="tendered"
              type="number"
              min={0}
              inputMode="numeric"
              className={inputClass}
              value={tendered || ""}
              onChange={(e) => setTendered(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
            />
            <div className="mt-2 flex flex-wrap gap-2">
              {[total, 10000, 20000, 50000, 100000]
                .filter((v, i, arr) => v >= total && arr.indexOf(v) === i)
                .map((v) => (
                  <button key={v} type="button" className={ghostBtn} onClick={() => setTendered(v)}>
                    {fmt(v)}
                  </button>
                ))}
            </div>
            <p className="mt-2 text-sm">
              {tendered >= total ? (
                <>Kembalian: <strong>{fmt(tendered - total)}</strong></>
              ) : (
                <span className="text-red-700 dark:text-red-300">
                  Kurang {fmt(total - tendered)}
                </span>
              )}
            </p>
          </div>
        )}

        {mode === "qris" && (
          <div className="space-y-3">
            {qrisPhotoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={qrisPhotoUrl}
                alt="QRIS toko"
                className="mx-auto max-h-72 rounded-lg border border-zinc-200 dark:border-zinc-800"
              />
            ) : (
              <p className="text-sm text-zinc-600 dark:text-zinc-400">
                QR toko belum diatur pemilik (menu Dashboard). Tunjukkan QRIS toko yang biasa
                dipakai, lalu tandai lunas setelah melihat bukti di aplikasi pelanggan.
              </p>
            )}
            <label className="flex min-h-11 items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                className="h-5 w-5"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
              Sudah melihat bukti pembayaran lunas
            </label>
          </div>
        )}

        {mode === "transfer" && (
          <label className="flex min-h-11 items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              className="h-5 w-5"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            Sudah melihat bukti transfer masuk
          </label>
        )}

        {mode === "split" && (
          <div className="space-y-3">
            {(
              [
                ["Tunai (Rp)", splitCash, setSplitCash],
                ["QRIS (Rp)", splitQris, setSplitQris],
                ["Transfer (Rp)", splitTransfer, setSplitTransfer],
                ["Uang tunai diterima (Rp)", splitTendered, setSplitTendered],
              ] as const
            ).map(([label, value, setter]) => (
              <div key={label}>
                <label className={labelClass}>{label}</label>
                <input
                  type="number"
                  min={0}
                  inputMode="numeric"
                  className={inputClass}
                  value={value || ""}
                  onChange={(e) =>
                    setter(Math.max(0, Math.floor(Number(e.target.value) || 0)))
                  }
                />
              </div>
            ))}
            <p className="text-sm">
              {splitDiff === 0 ? (
                <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                  Jumlah split pas dengan total.
                </span>
              ) : splitDiff > 0 ? (
                <span className="text-red-700 dark:text-red-300">
                  Masih kurang {fmt(splitDiff)}
                </span>
              ) : (
                <span className="text-red-700 dark:text-red-300">Lebih {fmt(-splitDiff)}</span>
              )}
              {splitCash > 0 && splitTendered > splitCash && (
                <> · Kembalian tunai {fmt(splitTendered - splitCash)}</>
              )}
            </p>
          </div>
        )}

        <button type="button" className={`${primaryBtn} w-full`} disabled={busy} onClick={submit}>
          {busy ? "Memproses…" : `Selesaikan pembayaran ${fmt(total)}`}
        </button>
      </div>
    </Modal>
  );
}

function CashDialog({
  onClose,
  onDone,
}: {
  onClose: () => void;
  onDone: (shift: PublicShift) => void;
}) {
  const [kind, setKind] = useState<"in" | "out">("out");
  const [amount, setAmount] = useState(0);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal title="Kas masuk/keluar" onClose={onClose}>
      <div className="space-y-3">
        <ErrorBox message={error} />
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              ["in", "Kas masuk"],
              ["out", "Kas keluar"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setKind(id)}
              className={`min-h-11 rounded-lg px-3 py-2 font-medium ${
                kind === id
                  ? "bg-emerald-700 text-white"
                  : "border border-zinc-300 dark:border-zinc-700"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div>
          <label className={labelClass}>Jumlah (Rp)</label>
          <input
            type="number"
            min={0}
            inputMode="numeric"
            className={inputClass}
            value={amount || ""}
            onChange={(e) => setAmount(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
          />
        </div>
        <div>
          <label className={labelClass}>Keterangan (wajib)</label>
          <input
            className={inputClass}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Mis. beli es batu"
          />
        </div>
        <button
          type="button"
          className={`${primaryBtn} w-full`}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              const result = await api<{ shift: PublicShift }>(
                "POST",
                "/api/shifts/cash-movements",
                { kind, amountIdr: amount, note },
              );
              onDone(result.shift);
            } catch (err) {
              setError(err instanceof Error ? err.message : "Gagal mencatat kas.");
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Menyimpan…" : "Simpan"}
        </button>
      </div>
    </Modal>
  );
}

function CloseShiftDialog({
  shift,
  onClose,
  onDone,
}: {
  shift: PublicShift;
  onClose: () => void;
  onDone: (closed: PublicShift) => void;
}) {
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const counted = useMemo(
    () => DENOMINATIONS.reduce((sum, d) => sum + d * (counts[String(d)] ?? 0), 0),
    [counts],
  );
  const variance = counted - shift.expectedCashIdr;
  return (
    <Modal title="Tutup shift" onClose={onClose}>
      <div className="space-y-3">
        <ErrorBox message={error} />
        <p className="text-sm">
          Kas yang diharapkan: <strong>{fmt(shift.expectedCashIdr)}</strong>. Hitung uang fisik
          per pecahan:
        </p>
        <div className="grid grid-cols-2 gap-3">
          {DENOMINATIONS.map((denom) => (
            <div key={denom}>
              <label className={labelClass}>{fmt(denom)}</label>
              <input
                type="number"
                min={0}
                inputMode="numeric"
                aria-label={`Jumlah pecahan ${denom}`}
                className={inputClass}
                value={counts[String(denom)] || ""}
                onChange={(e) =>
                  setCounts((prev) => ({
                    ...prev,
                    [String(denom)]: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                  }))
                }
              />
            </div>
          ))}
        </div>
        <p className="text-sm">
          Fisik terhitung: <strong>{fmt(counted)}</strong> · Selisih:{" "}
          <strong className={variance === 0 ? "" : "text-red-700 dark:text-red-300"}>
            {fmt(variance)}
          </strong>
        </p>
        <button
          type="button"
          className={`${primaryBtn} w-full`}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              const result = await api<{ shift: PublicShift }>("POST", "/api/shifts/close", {
                denominations: counts,
              });
              onDone(result.shift);
            } catch (err) {
              setError(err instanceof Error ? err.message : "Gagal menutup shift.");
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Menutup…" : "Tutup shift"}
        </button>
      </div>
    </Modal>
  );
}

function Receipt({ sale, onClose }: { sale: PublicSale; onClose: () => void }) {
  const when = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(sale.createdAt));
  const methodLabel: Record<string, string> = {
    cash: "Tunai",
    qris: "QRIS",
    transfer: "Transfer",
    kasbon: "Kasbon",
  };
  const waText = [
    `Struk ${sale.storeName}`,
    sale.receiptNo,
    ...sale.items.map((i) => `${i.productName} x${i.qty} = ${fmt(i.lineTotalIdr)}`),
    ...(sale.discountIdr > 0 ? [`Diskon: -${fmt(sale.discountIdr)}`] : []),
    `Total: ${fmt(sale.totalIdr)}`,
    ...sale.payments.map((p) => `${methodLabel[p.method]}: ${fmt(p.amountIdr)}`),
    ...(sale.changeIdr > 0 ? [`Kembalian: ${fmt(sale.changeIdr)}`] : []),
    "Terima kasih!",
  ].join("\n");
  return (
    <section aria-label="Struk" className="mx-auto mt-6 max-w-sm">
      <div className="receipt mx-auto w-[58mm] max-w-full bg-white p-3 font-mono text-[12px] leading-relaxed text-black shadow">
        <p className="text-center text-sm font-bold">{sale.storeName}</p>
        <p className="text-center">{sale.receiptNo}</p>
        <p className="text-center">
          {when} · Kasir {sale.cashierName}
        </p>
        <hr className="my-2 border-dashed border-black" />
        {sale.items.map((item, idx) => (
          <div key={idx}>
            <p>{item.productName}</p>
            <p className="flex justify-between">
              <span>
                {item.qty} x {fmt(item.priceIdr)}
              </span>
              <span>{fmt(item.lineTotalIdr)}</span>
            </p>
          </div>
        ))}
        <hr className="my-2 border-dashed border-black" />
        <p className="flex justify-between">
          <span>Subtotal</span>
          <span>{fmt(sale.subtotalIdr)}</span>
        </p>
        {sale.discountIdr > 0 && (
          <p className="flex justify-between">
            <span>Diskon</span>
            <span>-{fmt(sale.discountIdr)}</span>
          </p>
        )}
        <p className="flex justify-between font-bold">
          <span>Total</span>
          <span>{fmt(sale.totalIdr)}</span>
        </p>
        {sale.payments.map((p, idx) => (
          <div key={idx}>
            <p className="flex justify-between">
              <span>{methodLabel[p.method]}</span>
              <span>{fmt(p.amountIdr)}</span>
            </p>
            {p.tenderedIdr !== null && p.tenderedIdr > p.amountIdr && (
              <p className="flex justify-between">
                <span>Diterima</span>
                <span>{fmt(p.tenderedIdr)}</span>
              </p>
            )}
          </div>
        ))}
        {sale.changeIdr > 0 && (
          <p className="flex justify-between">
            <span>Kembalian</span>
            <span>{fmt(sale.changeIdr)}</span>
          </p>
        )}
        <hr className="my-2 border-dashed border-black" />
        <p className="text-center">Terima kasih!</p>
      </div>
      <div className="no-print mt-4 flex flex-wrap justify-center gap-2">
        <button type="button" className={primaryBtn} onClick={() => window.print()}>
          Cetak struk
        </button>
        <a
          className={`${ghostBtn} inline-flex items-center`}
          href={`https://wa.me/?text=${encodeURIComponent(waText)}`}
          target="_blank"
          rel="noreferrer"
        >
          Kirim via WhatsApp
        </a>
        <button type="button" className={ghostBtn} onClick={onClose}>
          Transaksi baru
        </button>
      </div>
    </section>
  );
}
