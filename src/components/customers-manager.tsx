"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CustomerDetail, PublicCustomer } from "@/lib/customers/service";
import { fmtRupiah, METHOD_LABEL } from "./receipt";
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

const KIND_LABEL: Record<string, string> = {
  charge: "Kasbon baru",
  payment: "Pembayaran",
  void: "Pembalikan void",
};

function formatWhen(ms: number) {
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(ms));
}

export function CustomersManager({ initialCustomers }: { initialCustomers: PublicCustomer[] }) {
  const [customers, setCustomers] = useState(initialCustomers);
  const [q, setQ] = useState("");
  const [onlyBalance, setOnlyBalance] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState<PublicCustomer | "new" | null>(null);
  const [detail, setDetail] = useState<CustomerDetail | null>(null);
  const first = useRef(true);

  const reload = useCallback(async () => {
    const params = new URLSearchParams();
    if (q.trim()) params.set("q", q.trim());
    if (onlyBalance) params.set("withBalance", "1");
    const result = await apiJson<{ customers: PublicCustomer[] }>(
      "GET",
      `/api/customers?${params}`,
    );
    setCustomers(result.customers);
  }, [q, onlyBalance]);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const timer = setTimeout(() => void reload().catch(() => undefined), 300);
    return () => clearTimeout(timer);
  }, [reload]);

  const totalBalance = customers.reduce((sum, c) => sum + c.balanceIdr, 0);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold">Pelanggan & kasbon</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            {customers.length} pelanggan · kasbon beredar {fmtRupiah(totalBalance)}
          </p>
        </div>
        <button type="button" className={primaryBtn} onClick={() => setEditing("new")}>
          Tambah pelanggan
        </button>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <input
          type="search"
          aria-label="Cari pelanggan"
          placeholder="Cari nama atau nomor WhatsApp…"
          className={`${inputClass} max-w-sm`}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <label className="flex min-h-11 items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            className="h-5 w-5"
            checked={onlyBalance}
            onChange={(e) => setOnlyBalance(e.target.checked)}
          />
          Hanya yang punya kasbon
        </label>
      </div>

      <div className="mt-4 space-y-3">
        <ErrorBox message={error} />
        {notice && (
          <p className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
            {notice}
          </p>
        )}
      </div>

      {customers.length === 0 ? (
        <p className={`${cardClass} mt-4 text-sm text-zinc-600 dark:text-zinc-400`}>
          {q || onlyBalance
            ? "Tidak ada pelanggan yang cocok. Coba kata lain atau matikan saringan kasbon."
            : "Belum ada pelanggan. Tambahkan pelanggan supaya bisa jualan kasbon dari layar Kasir."}
        </p>
      ) : (
        <ul className="mt-4 space-y-3">
          {customers.map((c) => (
            <li key={c.id} className={`${cardClass} flex flex-wrap items-center gap-3`}>
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{c.name}</p>
                <p className="text-sm text-zinc-600 dark:text-zinc-400">
                  {c.whatsapp ? `WhatsApp ${c.whatsapp}` : "Tanpa nomor WhatsApp"}
                </p>
              </div>
              <div className="text-right">
                <p className="text-xs text-zinc-600 dark:text-zinc-400">Saldo kasbon</p>
                <p
                  className={`font-bold ${c.balanceIdr > 0 ? "text-amber-700 dark:text-amber-400" : ""}`}
                >
                  {fmtRupiah(c.balanceIdr)}
                </p>
              </div>
              {c.reminderUrl && (
                <a
                  className={`${ghostBtn} inline-flex items-center`}
                  href={c.reminderUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  Ingatkan via WhatsApp
                </a>
              )}
              <button
                type="button"
                className={ghostBtn}
                onClick={async () => {
                  setError(null);
                  try {
                    const result = await apiJson<{ customer: CustomerDetail }>(
                      "GET",
                      `/api/customers/${c.id}`,
                    );
                    setDetail(result.customer);
                  } catch (err) {
                    setError(err instanceof Error ? err.message : "Gagal memuat pelanggan.");
                  }
                }}
              >
                Detail & bayar
              </button>
              <button type="button" className={ghostBtn} onClick={() => setEditing(c)}>
                Ubah
              </button>
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <CustomerForm
          customer={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onDone={async (message) => {
            setEditing(null);
            setNotice(message);
            await reload().catch(() => undefined);
          }}
        />
      )}
      {detail && (
        <CustomerDetailDialog
          detail={detail}
          onClose={() => setDetail(null)}
          onChanged={async (next, message) => {
            setDetail(next);
            setNotice(message);
            await reload().catch(() => undefined);
          }}
        />
      )}
    </div>
  );
}

function CustomerForm({
  customer,
  onClose,
  onDone,
}: {
  customer: PublicCustomer | null;
  onClose: () => void;
  onDone: (message: string) => Promise<void>;
}) {
  const [name, setName] = useState(customer?.name ?? "");
  const [whatsapp, setWhatsapp] = useState(customer?.whatsapp ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal title={customer ? "Ubah pelanggan" : "Tambah pelanggan"} onClose={onClose}>
      <div className="space-y-3">
        <ErrorBox message={error} />
        <div>
          <label className={labelClass} htmlFor="customer-name">
            Nama pelanggan
          </label>
          <input
            id="customer-name"
            className={inputClass}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Mis. Bu Sari"
          />
        </div>
        <div>
          <label className={labelClass} htmlFor="customer-wa">
            Nomor WhatsApp (opsional)
          </label>
          <input
            id="customer-wa"
            className={inputClass}
            inputMode="tel"
            value={whatsapp}
            onChange={(e) => setWhatsapp(e.target.value)}
            placeholder="081234567890"
          />
          <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
            Untuk pengingat kasbon. Format 08… akan diubah jadi 62… otomatis.
          </p>
        </div>
        <button
          type="button"
          className={`${primaryBtn} w-full`}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              if (customer)
                await apiJson("PATCH", `/api/customers/${customer.id}`, { name, whatsapp });
              else await apiJson("POST", "/api/customers", { name, whatsapp });
              await onDone(customer ? "Pelanggan diperbarui." : "Pelanggan ditambahkan.");
            } catch (err) {
              setError(err instanceof Error ? err.message : "Gagal menyimpan pelanggan.");
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Menyimpan…" : "Simpan"}
        </button>
        {customer && customer.balanceIdr === 0 && (
          <button
            type="button"
            className={`${ghostBtn} w-full text-red-700 dark:text-red-300`}
            disabled={busy}
            onClick={async () => {
              if (!window.confirm(`Hapus pelanggan ${customer.name}?`)) return;
              setBusy(true);
              setError(null);
              try {
                await apiJson("DELETE", `/api/customers/${customer.id}`);
                await onDone("Pelanggan dihapus.");
              } catch (err) {
                setError(err instanceof Error ? err.message : "Gagal menghapus pelanggan.");
              } finally {
                setBusy(false);
              }
            }}
          >
            Hapus pelanggan
          </button>
        )}
      </div>
    </Modal>
  );
}

function CustomerDetailDialog({
  detail,
  onClose,
  onChanged,
}: {
  detail: CustomerDetail;
  onClose: () => void;
  onChanged: (next: CustomerDetail, message: string) => Promise<void>;
}) {
  const [amount, setAmount] = useState(0);
  const [method, setMethod] = useState<"cash" | "qris" | "transfer">("cash");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal title={detail.name} onClose={onClose}>
      <div className="space-y-4">
        <ErrorBox message={error} />
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex-1">
            <p className="text-xs text-zinc-600 dark:text-zinc-400">Saldo kasbon</p>
            <p className="text-2xl font-bold">{fmtRupiah(detail.balanceIdr)}</p>
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              {detail.whatsapp ? `WhatsApp ${detail.whatsapp}` : "Tanpa nomor WhatsApp"}
            </p>
          </div>
          {detail.reminderUrl && (
            <a
              className={`${ghostBtn} inline-flex items-center`}
              href={detail.reminderUrl}
              target="_blank"
              rel="noreferrer"
            >
              Ingatkan via WhatsApp
            </a>
          )}
        </div>

        {detail.balanceIdr > 0 ? (
          <div className="space-y-3 rounded-xl border border-zinc-200 p-3 dark:border-zinc-800">
            <h3 className="font-semibold">Terima pembayaran kasbon</h3>
            <div>
              <label className={labelClass} htmlFor="kasbon-amount">
                Jumlah (Rp) — sebagian boleh
              </label>
              <input
                id="kasbon-amount"
                type="number"
                min={0}
                inputMode="numeric"
                className={inputClass}
                value={amount || ""}
                onChange={(e) => setAmount(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
              />
              <button
                type="button"
                className={`${ghostBtn} mt-2`}
                onClick={() => setAmount(detail.balanceIdr)}
              >
                Lunasi {fmtRupiah(detail.balanceIdr)}
              </button>
            </div>
            <div
              className="grid grid-cols-3 gap-2"
              role="tablist"
              aria-label="Metode pembayaran kasbon"
            >
              {(
                [
                  ["cash", "Tunai"],
                  ["qris", "QRIS"],
                  ["transfer", "Transfer"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={method === id}
                  onClick={() => setMethod(id)}
                  className={`min-h-11 rounded-lg px-2 py-2 font-medium ${
                    method === id
                      ? "bg-emerald-700 text-white"
                      : "border border-zinc-300 dark:border-zinc-700"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {method === "cash" && (
              <p className="text-xs text-zinc-600 dark:text-zinc-400">
                Tunai masuk kas shift terbuka kamu, jadi buka shift dulu di menu Kasir.
              </p>
            )}
            <button
              type="button"
              className={`${primaryBtn} w-full`}
              disabled={busy || amount <= 0}
              onClick={async () => {
                setBusy(true);
                setError(null);
                try {
                  const result = await apiJson<{ customer: CustomerDetail }>(
                    "POST",
                    `/api/customers/${detail.id}/kasbon`,
                    { amountIdr: amount, method },
                  );
                  setAmount(0);
                  await onChanged(
                    result.customer,
                    `Pembayaran kasbon ${detail.name} tercatat. Sisa saldo ${fmtRupiah(result.customer.balanceIdr)}.`,
                  );
                } catch (err) {
                  setError(err instanceof Error ? err.message : "Gagal mencatat pembayaran.");
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? "Menyimpan…" : "Catat pembayaran"}
            </button>
          </div>
        ) : (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Tidak ada saldo kasbon. Jualan kasbon bisa dilakukan dari layar Kasir.
          </p>
        )}

        <div>
          <h3 className="font-semibold">Riwayat kasbon</h3>
          {detail.entries.length === 0 ? (
            <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
              Belum ada riwayat kasbon untuk pelanggan ini.
            </p>
          ) : (
            <ul className="mt-2 divide-y divide-zinc-200 dark:divide-zinc-800">
              {detail.entries.map((e) => (
                <li key={e.id} className="flex items-center gap-3 py-2 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">
                      {KIND_LABEL[e.kind]}
                      {e.receiptNo ? ` · ${e.receiptNo}` : ""}
                      {e.method ? ` · ${METHOD_LABEL[e.method]}` : ""}
                    </p>
                    <p className="text-zinc-600 dark:text-zinc-400">
                      {formatWhen(e.createdAt)} · {e.actorName}
                      {e.note ? ` · ${e.note}` : ""}
                    </p>
                  </div>
                  <span
                    className={`font-semibold ${e.kind === "charge" ? "text-amber-700 dark:text-amber-400" : "text-emerald-700 dark:text-emerald-400"}`}
                  >
                    {e.kind === "charge" ? "+" : "−"}
                    {fmtRupiah(e.amountIdr)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Modal>
  );
}
