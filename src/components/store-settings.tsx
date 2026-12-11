"use client";

import { useState } from "react";
import type { StoreSettings } from "@/lib/pos/service";
import { ErrorBox } from "./ui";

const inputClass =
  "min-h-11 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-base outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/30 dark:border-zinc-700 dark:bg-zinc-900";

/** Pengaturan toko pemilik: batas diskon kasir (FR-20) + foto QRIS (US-010). */
export function StoreSettingsCard({ initial }: { initial: StoreSettings }) {
  const [limit, setLimit] = useState(initial.cashierDiscountLimitIdr);
  const [qrisUrl, setQrisUrl] = useState(initial.qrisPhotoUrl);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function saveLimit() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cashierDiscountLimitIdr: limit }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Gagal menyimpan pengaturan.");
      setNotice("Batas diskon kasir tersimpan.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan pengaturan.");
    } finally {
      setBusy(false);
    }
  }

  async function uploadQris(file: File) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const uploadRes = await fetch("/api/uploads", { method: "POST", body: form });
      const upload = (await uploadRes.json().catch(() => ({}))) as {
        error?: string;
        photoKey?: string;
        photoUrl?: string;
      };
      if (!uploadRes.ok || !upload.photoKey)
        throw new Error(upload.error || "Gagal mengunggah foto QRIS.");
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ qrisPhotoKey: upload.photoKey }),
      });
      if (!res.ok) throw new Error("Foto terunggah tetapi gagal disimpan sebagai QRIS toko.");
      setQrisUrl(upload.photoUrl ?? null);
      setNotice("Foto QRIS toko tersimpan dan akan tampil di layar bayar.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal mengunggah foto QRIS.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-6 rounded-2xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
      <h2 className="font-semibold">Pengaturan kasir</h2>
      <div className="mt-3 space-y-4">
        <ErrorBox message={error} />
        {notice && (
          <p className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
            {notice}
          </p>
        )}
        <div>
          <label htmlFor="discount-limit" className="mb-1 block text-sm font-medium">
            Batas diskon kasir per transaksi (Rp)
          </label>
          <p className="mb-2 text-sm text-zinc-600 dark:text-zinc-400">
            Diskon di atas batas ini butuh persetujuan akun pemilik di layar kasir.
          </p>
          <div className="flex gap-2">
            <input
              id="discount-limit"
              type="number"
              min={0}
              inputMode="numeric"
              className={inputClass}
              value={limit || ""}
              onChange={(e) => setLimit(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
            />
            <button
              type="button"
              disabled={busy}
              onClick={saveLimit}
              className="min-h-11 shrink-0 rounded-lg bg-emerald-700 px-4 py-2 font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
            >
              Simpan
            </button>
          </div>
        </div>
        <div>
          <p className="mb-1 text-sm font-medium">Foto QRIS toko</p>
          <p className="mb-2 text-sm text-zinc-600 dark:text-zinc-400">
            Ditampilkan ke pelanggan saat bayar QRIS manual.
          </p>
          {qrisUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={qrisUrl}
              alt="QRIS toko"
              className="mb-2 max-h-40 rounded-lg border border-zinc-200 dark:border-zinc-800"
            />
          )}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            aria-label="Unggah foto QRIS toko"
            className="min-h-11 w-full text-sm"
            disabled={busy}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void uploadQris(file);
            }}
          />
        </div>
      </div>
    </section>
  );
}
