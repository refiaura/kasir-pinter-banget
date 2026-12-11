"use client";

import { useState } from "react";
import type { ReportSummary } from "@/lib/reports/service";
import { fmtRupiah, METHOD_LABEL } from "./receipt";
import { ErrorBox, apiJson, cardClass, ghostBtn, inputClass, labelClass, primaryBtn } from "./ui";

function formatDay(date: string) {
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "numeric",
    month: "short",
  }).format(new Date(`${date}T12:00:00+07:00`));
}

export function ReportsManager({ initialReport }: { initialReport: ReportSummary }) {
  const [report, setReport] = useState(initialReport);
  const [from, setFrom] = useState(initialReport.from);
  const [to, setTo] = useState(initialReport.to);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const maxDaily = Math.max(1, ...report.daily.map((d) => d.omzetIdr));

  async function load(nextFrom: string, nextTo: string) {
    setBusy(true);
    setError(null);
    try {
      const result = await apiJson<{ report: ReportSummary }>(
        "GET",
        `/api/reports?from=${nextFrom}&to=${nextTo}`,
      );
      setReport(result.report);
      setFrom(result.report.from);
      setTo(result.report.to);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memuat laporan.");
    } finally {
      setBusy(false);
    }
  }

  function preset(days: number) {
    const toDate = new Date();
    const fromDate = new Date(Date.now() - (days - 1) * 24 * 60 * 60 * 1000);
    const fmtDate = (d: Date) =>
      new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Jakarta",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(d);
    void load(fmtDate(fromDate), fmtDate(toDate));
  }

  return (
    <div>
      <h1 className="text-2xl font-bold">Laporan</h1>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        Rentang tanggal Asia/Jakarta. Transaksi void tidak dihitung omzet.
      </p>

      <div className="mt-4 flex flex-wrap items-end gap-3">
        <div>
          <label className={labelClass} htmlFor="report-from">
            Dari tanggal
          </label>
          <input
            id="report-from"
            type="date"
            className={inputClass}
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </div>
        <div>
          <label className={labelClass} htmlFor="report-to">
            Sampai tanggal
          </label>
          <input
            id="report-to"
            type="date"
            className={inputClass}
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </div>
        <button
          type="button"
          className={primaryBtn}
          disabled={busy}
          onClick={() => void load(from, to)}
        >
          {busy ? "Memuat…" : "Terapkan"}
        </button>
        <button type="button" className={ghostBtn} disabled={busy} onClick={() => preset(1)}>
          Hari ini
        </button>
        <button type="button" className={ghostBtn} disabled={busy} onClick={() => preset(7)}>
          7 hari
        </button>
        <button type="button" className={ghostBtn} disabled={busy} onClick={() => preset(30)}>
          30 hari
        </button>
      </div>

      <div className="mt-4">
        <ErrorBox message={error} />
      </div>

      <section className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Omzet", fmtRupiah(report.omzetIdr)],
          ["Transaksi", String(report.salesCount)],
          ["Total diskon", fmtRupiah(report.discountIdr)],
          ["Void", `${report.voidCount} (${fmtRupiah(report.voidIdr)})`],
        ].map(([label, value]) => (
          <div key={label} className={cardClass}>
            <p className="text-sm text-zinc-600 dark:text-zinc-400">{label}</p>
            <p className="mt-1 text-2xl font-bold">{value}</p>
          </div>
        ))}
      </section>

      {report.salesCount === 0 ? (
        <p className={`${cardClass} mt-4 text-sm text-zinc-600 dark:text-zinc-400`}>
          Belum ada transaksi pada rentang ini. Coba rentang lain, atau mulai berjualan dari menu
          Kasir.
        </p>
      ) : (
        <>
          <section className={`${cardClass} mt-4`}>
            <h2 className="font-semibold">Omzet harian</h2>
            <div className="mt-4 flex items-end gap-1 overflow-x-auto pb-1" aria-hidden="true">
              {report.daily.map((d) => (
                <div key={d.date} className="flex min-w-10 flex-1 flex-col items-center gap-1">
                  <span className="text-[10px] text-zinc-600 dark:text-zinc-400">
                    {d.omzetIdr > 0 ? fmtRupiah(d.omzetIdr).replace("Rp", "") : "0"}
                  </span>
                  <div
                    className="w-full rounded-t bg-emerald-600"
                    style={{
                      height: `${Math.max(4, Math.round((d.omzetIdr / maxDaily) * 120))}px`,
                    }}
                  />
                  <span className="text-[10px] whitespace-nowrap text-zinc-600 dark:text-zinc-400">
                    {formatDay(d.date)}
                  </span>
                </div>
              ))}
            </div>
            <ul className="sr-only">
              {report.daily.map((d) => (
                <li key={d.date}>
                  {d.date}: {fmtRupiah(d.omzetIdr)} dari {d.salesCount} transaksi
                </li>
              ))}
            </ul>
          </section>

          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <section className={cardClass}>
              <h2 className="font-semibold">Per metode bayar</h2>
              <ul className="mt-3 divide-y divide-zinc-200 dark:divide-zinc-800">
                {report.byMethod.map((m) => (
                  <li key={m.method} className="flex items-center gap-3 py-2 text-sm">
                    <span className="flex-1 font-medium">{METHOD_LABEL[m.method]}</span>
                    <span className="text-zinc-600 dark:text-zinc-400">{m.count}×</span>
                    <span className="font-semibold">{fmtRupiah(m.amountIdr)}</span>
                  </li>
                ))}
              </ul>
            </section>

            <section className={cardClass}>
              <h2 className="font-semibold">Produk terlaris</h2>
              {report.topProducts.length === 0 ? (
                <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
                  Belum ada produk terjual.
                </p>
              ) : (
                <ol className="mt-3 divide-y divide-zinc-200 dark:divide-zinc-800">
                  {report.topProducts.map((p, idx) => (
                    <li key={p.productId} className="flex items-center gap-3 py-2 text-sm">
                      <span className="w-6 text-zinc-600 dark:text-zinc-400">{idx + 1}.</span>
                      <span className="min-w-0 flex-1 truncate font-medium">{p.productName}</span>
                      <span className="text-zinc-600 dark:text-zinc-400">{p.qty} terjual</span>
                      <span className="font-semibold">{fmtRupiah(p.omzetIdr)}</span>
                    </li>
                  ))}
                </ol>
              )}
            </section>

            <section className={cardClass}>
              <h2 className="font-semibold">Per kasir</h2>
              {report.byCashier.length === 0 ? (
                <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
                  Belum ada transaksi kasir.
                </p>
              ) : (
                <ul className="mt-3 divide-y divide-zinc-200 dark:divide-zinc-800">
                  {report.byCashier.map((c) => (
                    <li key={c.cashierId} className="flex items-center gap-3 py-2 text-sm">
                      <span className="min-w-0 flex-1 truncate font-medium">{c.cashierName}</span>
                      <span className="text-zinc-600 dark:text-zinc-400">
                        {c.salesCount} transaksi
                      </span>
                      <span className="font-semibold">{fmtRupiah(c.omzetIdr)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
