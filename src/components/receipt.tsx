"use client";

import type { PublicSale } from "@/lib/pos/service";

const rupiah = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0,
});
export const fmtRupiah = (n: number) => rupiah.format(n);

export const METHOD_LABEL: Record<string, string> = {
  cash: "Tunai",
  qris: "QRIS",
  transfer: "Transfer",
  kasbon: "Kasbon",
};

/**
 * Struk 58mm cetak browser (FR-32 dasar). Cetak ulang dari riwayat diberi
 * penanda "CETAK ULANG" (US-016); transaksi void ditandai VOID.
 */
export function Receipt({
  sale,
  reprint = false,
  onClose,
  closeLabel = "Transaksi baru",
}: {
  sale: PublicSale;
  reprint?: boolean;
  onClose: () => void;
  closeLabel?: string;
}) {
  const when = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(sale.createdAt));
  const waText = [
    `Struk ${sale.storeName}`,
    sale.receiptNo,
    ...(reprint ? ["(cetak ulang)"] : []),
    ...sale.items.map((i) => `${i.productName} x${i.qty} = ${fmtRupiah(i.lineTotalIdr)}`),
    ...(sale.discountIdr > 0 ? [`Diskon: -${fmtRupiah(sale.discountIdr)}`] : []),
    `Total: ${fmtRupiah(sale.totalIdr)}`,
    ...sale.payments.map((p) => `${METHOD_LABEL[p.method]}: ${fmtRupiah(p.amountIdr)}`),
    ...(sale.customerName ? [`Pelanggan: ${sale.customerName}`] : []),
    ...(sale.changeIdr > 0 ? [`Kembalian: ${fmtRupiah(sale.changeIdr)}`] : []),
    "Terima kasih!",
  ].join("\n");
  return (
    <section aria-label="Struk" className="mx-auto mt-6 max-w-sm">
      <div className="receipt mx-auto w-[58mm] max-w-full bg-white p-3 font-mono text-[12px] leading-relaxed text-black shadow">
        <p className="text-center text-sm font-bold">{sale.storeName}</p>
        <p className="text-center">{sale.receiptNo}</p>
        {reprint && <p className="text-center font-bold">*** CETAK ULANG ***</p>}
        {sale.status === "void" && <p className="text-center font-bold">*** VOID ***</p>}
        <p className="text-center">
          {when} · Kasir {sale.cashierName}
        </p>
        {sale.customerName && <p className="text-center">Pelanggan: {sale.customerName}</p>}
        <hr className="my-2 border-dashed border-black" />
        {sale.items.map((item, idx) => (
          <div key={idx}>
            <p>{item.productName}</p>
            <p className="flex justify-between">
              <span>
                {item.qty} x {fmtRupiah(item.priceIdr)}
              </span>
              <span>{fmtRupiah(item.lineTotalIdr)}</span>
            </p>
          </div>
        ))}
        <hr className="my-2 border-dashed border-black" />
        <p className="flex justify-between">
          <span>Subtotal</span>
          <span>{fmtRupiah(sale.subtotalIdr)}</span>
        </p>
        {sale.discountIdr > 0 && (
          <p className="flex justify-between">
            <span>Diskon</span>
            <span>-{fmtRupiah(sale.discountIdr)}</span>
          </p>
        )}
        <p className="flex justify-between font-bold">
          <span>Total</span>
          <span>{fmtRupiah(sale.totalIdr)}</span>
        </p>
        {sale.payments.map((p, idx) => (
          <div key={idx}>
            <p className="flex justify-between">
              <span>{METHOD_LABEL[p.method]}</span>
              <span>{fmtRupiah(p.amountIdr)}</span>
            </p>
            {p.tenderedIdr !== null && p.tenderedIdr > p.amountIdr && (
              <p className="flex justify-between">
                <span>Diterima</span>
                <span>{fmtRupiah(p.tenderedIdr)}</span>
              </p>
            )}
          </div>
        ))}
        {sale.changeIdr > 0 && (
          <p className="flex justify-between">
            <span>Kembalian</span>
            <span>{fmtRupiah(sale.changeIdr)}</span>
          </p>
        )}
        <hr className="my-2 border-dashed border-black" />
        <p className="text-center">Terima kasih!</p>
      </div>
      <div className="no-print mt-4 flex flex-wrap justify-center gap-2">
        <button
          type="button"
          className="min-h-11 rounded-lg bg-emerald-700 px-4 py-2 font-semibold text-white hover:bg-emerald-800"
          onClick={() => window.print()}
        >
          Cetak struk
        </button>
        <a
          className="inline-flex min-h-11 items-center rounded-lg border border-zinc-300 px-3 py-2 text-sm font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
          href={`https://wa.me/?text=${encodeURIComponent(waText)}`}
          target="_blank"
          rel="noreferrer"
        >
          Kirim via WhatsApp
        </a>
        <button
          type="button"
          className="min-h-11 rounded-lg border border-zinc-300 px-3 py-2 text-sm font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
          onClick={onClose}
        >
          {closeLabel}
        </button>
      </div>
    </section>
  );
}
