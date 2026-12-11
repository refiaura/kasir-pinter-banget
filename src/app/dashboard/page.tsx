import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { countProducts, listLowStockProducts } from "@/lib/catalog/service";
import { StoreSettingsCard } from "@/components/store-settings";
import { kasbonSummary } from "@/lib/customers/service";
import { getStoreSettings } from "@/lib/pos/service";
import { getDashboardSummary } from "@/lib/reports/service";
import { getDb } from "@/lib/db/client";
import { currentUser } from "@/lib/http";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const user = await currentUser();
  if (!user) redirect("/masuk");
  const db = await getDb();
  const isOwner = user.role === "owner";
  const [productCount, lowStock, settings, summary, kasbon] = await Promise.all([
    countProducts(db, user),
    isOwner ? listLowStockProducts(db, user, 10) : Promise.resolve([]),
    isOwner ? getStoreSettings(db, user) : Promise.resolve(null),
    isOwner ? getDashboardSummary(db, user) : Promise.resolve(null),
    isOwner ? kasbonSummary(db, user) : Promise.resolve(null),
  ]);
  const rupiah = new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  });
  const maxDaily = Math.max(1, ...(summary?.last7Days.map((d) => d.omzetIdr) ?? [1]));
  return (
    <AppShell user={user}>
      <h1 className="text-2xl font-bold">Dashboard</h1>

      <section className="mt-6 grid gap-4 sm:grid-cols-2">
        <div className="rounded-2xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
          <p className="text-sm text-zinc-600 dark:text-zinc-400">Produk di katalog</p>
          <p className="mt-1 text-3xl font-bold">{productCount}</p>
          <Link
            href="/produk"
            className="mt-2 inline-flex min-h-11 items-center font-semibold text-emerald-700 underline dark:text-emerald-400"
          >
            {productCount === 0 && user.role === "owner"
              ? "Isi katalog contoh / tambah produk"
              : "Lihat produk & stok"}
          </Link>
        </div>
        <div className="rounded-2xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            {summary ? "Omzet hari ini" : "Penjualan"}
          </p>
          {summary ? (
            <>
              <p className="mt-1 text-3xl font-bold">{rupiah.format(summary.todayOmzetIdr)}</p>
              <p className="text-sm text-zinc-600 dark:text-zinc-400">
                {summary.todaySalesCount} transaksi hari ini (Asia/Jakarta)
              </p>
            </>
          ) : (
            <p className="mt-2 max-w-prose text-sm text-zinc-600 dark:text-zinc-400">
              Buka shift dan berjualan tunai, QRIS, transfer, split, atau kasbon.
            </p>
          )}
          <Link
            href="/kasir"
            className="mt-2 inline-flex min-h-11 items-center font-semibold text-emerald-700 underline dark:text-emerald-400"
          >
            Buka layar kasir
          </Link>
        </div>
      </section>

      {summary && kasbon && (
        <section className="mt-6 grid gap-4 lg:grid-cols-[2fr_1fr]">
          <div className="rounded-2xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
            <h2 className="font-semibold">Omzet 7 hari terakhir</h2>
            <div className="mt-4 flex items-end gap-2" aria-hidden="true">
              {summary.last7Days.map((d) => (
                <div key={d.date} className="flex flex-1 flex-col items-center gap-1">
                  <span className="text-[10px] text-zinc-600 dark:text-zinc-400">
                    {d.omzetIdr > 0 ? rupiah.format(d.omzetIdr).replace("Rp", "") : "0"}
                  </span>
                  <div
                    className="w-full rounded-t bg-emerald-600"
                    style={{
                      height: `${Math.max(4, Math.round((d.omzetIdr / maxDaily) * 100))}px`,
                    }}
                  />
                  <span className="text-[10px] whitespace-nowrap text-zinc-600 dark:text-zinc-400">
                    {new Intl.DateTimeFormat("id-ID", {
                      timeZone: "Asia/Jakarta",
                      day: "numeric",
                      month: "short",
                    }).format(new Date(`${d.date}T12:00:00+07:00`))}
                  </span>
                </div>
              ))}
            </div>
            <ul className="sr-only">
              {summary.last7Days.map((d) => (
                <li key={d.date}>
                  {d.date}: {rupiah.format(d.omzetIdr)} dari {d.salesCount} transaksi
                </li>
              ))}
            </ul>
            <Link
              href="/laporan"
              className="mt-3 inline-flex min-h-11 items-center font-semibold text-emerald-700 underline dark:text-emerald-400"
            >
              Lihat laporan lengkap
            </Link>
          </div>
          <div className="rounded-2xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
            <h2 className="font-semibold">Kasbon beredar</h2>
            <p className="mt-1 text-3xl font-bold">{rupiah.format(kasbon.totalIdr)}</p>
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              {kasbon.customerCount === 0
                ? "Tidak ada pelanggan berutang. Aman."
                : `dari ${kasbon.customerCount} pelanggan`}
            </p>
            <Link
              href="/pelanggan"
              className="mt-3 inline-flex min-h-11 items-center font-semibold text-emerald-700 underline dark:text-emerald-400"
            >
              Kelola pelanggan & kasbon
            </Link>
          </div>
        </section>
      )}

      {user.role === "owner" && (
        <section className="mt-6 rounded-2xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
          <h2 className="font-semibold">Peringatan stok menipis</h2>
          {lowStock.length === 0 ? (
            <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
              {productCount === 0
                ? "Belum ada produk. Stok yang menipis akan tampil di sini."
                : "Semua stok di atas ambang menipis. Aman."}
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-zinc-200 dark:divide-zinc-800">
              {lowStock.map((p) => (
                <li key={p.id} className="flex items-center gap-3 py-2">
                  <span className="min-w-0 flex-1 truncate font-medium">{p.name}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                      p.stock === 0
                        ? "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200"
                        : "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200"
                    }`}
                  >
                    {p.stock === 0 ? "Stok habis" : "Stok menipis"}
                  </span>
                  <span className="text-sm">Stok {p.stock}</span>
                </li>
              ))}
            </ul>
          )}
          <Link
            href="/produk"
            className="mt-3 inline-flex min-h-11 items-center font-semibold text-emerald-700 underline dark:text-emerald-400"
          >
            Kelola stok di menu Produk
          </Link>
        </section>
      )}

      {settings && <StoreSettingsCard initial={settings} />}

      {user.role === "owner" && (
        <section className="mt-6 rounded-2xl border border-dashed border-zinc-300 bg-white p-6 dark:border-zinc-700 dark:bg-zinc-900">
          <h2 className="font-semibold">Langkah berikutnya</h2>
          <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm">
            <li>
              Buat akun kasir di menu{" "}
              <Link
                href="/pengguna"
                className="font-semibold text-emerald-700 underline dark:text-emerald-400"
              >
                Pengguna
              </Link>
              .
            </li>
            <li>Siapkan kategori, produk, dan stok di menu Produk.</li>
            <li>Buka shift di menu Kasir dan mulai berjualan.</li>
          </ol>
        </section>
      )}
    </AppShell>
  );
}
