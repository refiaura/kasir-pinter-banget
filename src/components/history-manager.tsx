"use client";

import { useState } from "react";
import type { PublicUser } from "@/lib/auth/service";
import type { PublicSale } from "@/lib/pos/service";
import { METHOD_LABEL, Receipt, fmtRupiah } from "./receipt";
import {
  ErrorBox,
  Modal,
  apiJson,
  cardClass,
  ghostBtn,
  inputClass,
  labelClass,
  primaryBtn,
} from "./ui";

function formatWhen(ms: number) {
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(ms));
}

function jakartaToday(offsetDays = 0) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(Date.now() + offsetDays * 24 * 60 * 60 * 1000));
}

export function HistoryManager({
  initialSales,
  users,
  isOwner,
}: {
  initialSales: PublicSale[];
  users: PublicUser[];
  isOwner: boolean;
}) {
  const [sales, setSales] = useState(initialSales);
  const [from, setFrom] = useState(jakartaToday(-29));
  const [to, setTo] = useState(jakartaToday());
  const [cashierId, setCashierId] = useState("");
  const [method, setMethod] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [detail, setDetail] = useState<PublicSale | null>(null);
  const [reprint, setReprint] = useState<PublicSale | null>(null);

  async function load() {
    setBusy(true);
    setError(null);
    try {
      const params = new URLSearchParams({ from, to, limit: "100" });
      if (cashierId) params.set("cashierId", cashierId);
      if (method) params.set("method", method);
      if (status) params.set("status", status);
      const result = await apiJson<{ sales: PublicSale[] }>("GET", `/api/sales?${params}`);
      setSales(result.sales);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memuat riwayat.");
    } finally {
      setBusy(false);
    }
  }

  const totalOmzet = sales
    .filter((s) => s.status === "completed")
    .reduce((sum, s) => sum + s.totalIdr, 0);

  return (
    <div className={reprint ? "no-print" : undefined}>
      <h1 className="text-2xl font-bold">Riwayat transaksi</h1>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        {isOwner ? "Semua transaksi toko." : "Transaksi milikmu sendiri."} Omzet rentang ini (tanpa
        void): <strong>{fmtRupiah(totalOmzet)}</strong>
      </p>

      <div className="mt-4 flex flex-wrap items-end gap-3">
        <div>
          <label className={labelClass} htmlFor="history-from">
            Dari tanggal
          </label>
          <input
            id="history-from"
            type="date"
            className={inputClass}
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </div>
        <div>
          <label className={labelClass} htmlFor="history-to">
            Sampai tanggal
          </label>
          <input
            id="history-to"
            type="date"
            className={inputClass}
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </div>
        {isOwner && (
          <div>
            <label className={labelClass} htmlFor="history-cashier">
              Kasir
            </label>
            <select
              id="history-cashier"
              className={inputClass}
              value={cashierId}
              onChange={(e) => setCashierId(e.target.value)}
            >
              <option value="">Semua kasir</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.role === "owner" ? "Pemilik" : "Kasir"})
                </option>
              ))}
            </select>
          </div>
        )}
        <div>
          <label className={labelClass} htmlFor="history-method">
            Metode bayar
          </label>
          <select
            id="history-method"
            className={inputClass}
            value={method}
            onChange={(e) => setMethod(e.target.value)}
          >
            <option value="">Semua metode</option>
            <option value="cash">Tunai</option>
            <option value="qris">QRIS</option>
            <option value="transfer">Transfer</option>
            <option value="kasbon">Kasbon</option>
          </select>
        </div>
        <div>
          <label className={labelClass} htmlFor="history-status">
            Status
          </label>
          <select
            id="history-status"
            className={inputClass}
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="">Semua status</option>
            <option value="completed">Selesai</option>
            <option value="void">Void</option>
          </select>
        </div>
        <button type="button" className={primaryBtn} disabled={busy} onClick={() => void load()}>
          {busy ? "Memuat…" : "Terapkan"}
        </button>
      </div>

      <div className="mt-4 space-y-3">
        <ErrorBox message={error} />
        {notice && (
          <p className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
            {notice}
          </p>
        )}
      </div>

      {sales.length === 0 ? (
        <p className={`${cardClass} mt-4 text-sm text-zinc-600 dark:text-zinc-400`}>
          Tidak ada transaksi pada saringan ini. Coba rentang tanggal lain, atau mulai berjualan
          dari menu Kasir.
        </p>
      ) : (
        <ul className="mt-4 space-y-3">
          {sales.map((s) => (
            <li key={s.id} className={`${cardClass} flex flex-wrap items-center gap-3`}>
              <div className="min-w-0 flex-1">
                <p className="font-semibold">
                  {s.receiptNo}
                  {s.status === "void" && (
                    <span className="ml-2 rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-800 dark:bg-red-950 dark:text-red-200">
                      VOID
                    </span>
                  )}
                </p>
                <p className="text-sm text-zinc-600 dark:text-zinc-400">
                  {formatWhen(s.createdAt)} · {s.cashierName}
                  {s.customerName ? ` · ${s.customerName}` : ""} ·{" "}
                  {s.payments.map((p) => METHOD_LABEL[p.method]).join(" + ") || "Tanpa pembayaran"}
                </p>
              </div>
              <p className={`font-bold ${s.status === "void" ? "line-through opacity-60" : ""}`}>
                {fmtRupiah(s.totalIdr)}
              </p>
              <button type="button" className={ghostBtn} onClick={() => setDetail(s)}>
                Detail
              </button>
              <button type="button" className={ghostBtn} onClick={() => setReprint(s)}>
                Cetak ulang
              </button>
            </li>
          ))}
        </ul>
      )}

      {detail && (
        <SaleDetailDialog
          sale={detail}
          isOwner={isOwner}
          onClose={() => setDetail(null)}
          onReprint={() => {
            setReprint(detail);
            setDetail(null);
          }}
          onVoided={async (next) => {
            setDetail(next);
            setNotice(`Transaksi ${next.receiptNo} di-void. Stok dan kasbon sudah dibalik.`);
            await load();
          }}
        />
      )}
      {reprint && (
        <Receipt sale={reprint} reprint closeLabel="Tutup" onClose={() => setReprint(null)} />
      )}
    </div>
  );
}

function SaleDetailDialog({
  sale,
  isOwner,
  onClose,
  onReprint,
  onVoided,
}: {
  sale: PublicSale;
  isOwner: boolean;
  onClose: () => void;
  onReprint: () => void;
  onVoided: (next: PublicSale) => Promise<void>;
}) {
  const [voiding, setVoiding] = useState(false);
  const [reason, setReason] = useState("");
  const [approvalId, setApprovalId] = useState("");
  const [approvalPassword, setApprovalPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal title={sale.receiptNo} onClose={onClose}>
      <div className="space-y-4">
        <ErrorBox message={error} />
        <div className="text-sm">
          <p>
            {formatWhen(sale.createdAt)} · Kasir {sale.cashierName}
            {sale.customerName ? ` · Pelanggan ${sale.customerName}` : ""}
          </p>
          {sale.status === "void" && (
            <p className="mt-1 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
              Sudah di-void{sale.voidedAt ? ` pada ${formatWhen(sale.voidedAt)}` : ""}
              {sale.voidedByName ? ` oleh ${sale.voidedByName}` : ""}
              {sale.voidApprovedByName ? `, disetujui ${sale.voidApprovedByName}` : ""}. Alasan:{" "}
              {sale.voidReason}
            </p>
          )}
        </div>
        <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
          {sale.items.map((item, idx) => (
            <li key={idx} className="flex items-center gap-3 py-2 text-sm">
              <span className="min-w-0 flex-1">
                {item.productName}
                <span className="block text-zinc-600 dark:text-zinc-400">
                  {item.qty} × {fmtRupiah(item.priceIdr)}
                </span>
              </span>
              <span className="font-semibold">{fmtRupiah(item.lineTotalIdr)}</span>
            </li>
          ))}
        </ul>
        <div className="space-y-1 text-sm">
          <p className="flex justify-between">
            <span>Subtotal</span>
            <span>{fmtRupiah(sale.subtotalIdr)}</span>
          </p>
          {sale.discountIdr > 0 && (
            <p className="flex justify-between">
              <span>
                Diskon
                {sale.discountApprovedByName ? ` (disetujui ${sale.discountApprovedByName})` : ""}
              </span>
              <span>-{fmtRupiah(sale.discountIdr)}</span>
            </p>
          )}
          <p className="flex justify-between text-base font-bold">
            <span>Total</span>
            <span>{fmtRupiah(sale.totalIdr)}</span>
          </p>
          {sale.payments.map((p, idx) => (
            <p key={idx} className="flex justify-between">
              <span>{METHOD_LABEL[p.method]}</span>
              <span>{fmtRupiah(p.amountIdr)}</span>
            </p>
          ))}
          {sale.changeIdr > 0 && (
            <p className="flex justify-between">
              <span>Kembalian</span>
              <span>{fmtRupiah(sale.changeIdr)}</span>
            </p>
          )}
        </div>

        <button type="button" className={`${primaryBtn} w-full`} onClick={onReprint}>
          Cetak ulang struk
        </button>

        {sale.status === "completed" &&
          (!voiding ? (
            <button
              type="button"
              className={`${ghostBtn} w-full text-red-700 dark:text-red-300`}
              onClick={() => setVoiding(true)}
            >
              Void transaksi ini
            </button>
          ) : (
            <div className="space-y-3 rounded-xl border border-red-300 p-3 dark:border-red-900">
              <h3 className="font-semibold">Void transaksi</h3>
              <p className="text-sm text-zinc-600 dark:text-zinc-400">
                Stok dikembalikan, kasbon dibalik, kas shift terbuka disesuaikan. Tindakan ini
                tercatat di audit log dan tidak bisa dibatalkan.
              </p>
              <div>
                <label className={labelClass} htmlFor="void-reason">
                  Alasan void (wajib)
                </label>
                <input
                  id="void-reason"
                  className={inputClass}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Mis. salah input produk"
                />
              </div>
              {!isOwner && (
                <div className="space-y-2">
                  <p className="text-sm font-medium">
                    Void oleh kasir butuh persetujuan pemilik dengan akunnya.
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
              <button
                type="button"
                className="min-h-11 w-full rounded-lg bg-red-700 px-4 py-2 font-semibold text-white hover:bg-red-800 disabled:opacity-60"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setError(null);
                  try {
                    const result = await apiJson<{ sale: PublicSale }>(
                      "POST",
                      `/api/sales/${sale.id}/void`,
                      {
                        reason,
                        approval: isOwner
                          ? null
                          : { identifier: approvalId, password: approvalPassword },
                      },
                    );
                    setApprovalPassword("");
                    await onVoided(result.sale);
                  } catch (err) {
                    setError(err instanceof Error ? err.message : "Void gagal. Coba lagi.");
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {busy ? "Memproses…" : "Ya, void transaksi"}
              </button>
            </div>
          ))}
      </div>
    </Modal>
  );
}
