import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { currentUser } from "@/lib/http";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const user = await currentUser();
  if (!user) redirect("/masuk");
  return (
    <AppShell user={user}>
      <h1 className="text-2xl font-bold">Dashboard</h1>
      <section className="mt-6 rounded-2xl border border-dashed border-zinc-300 bg-white p-6 dark:border-zinc-700 dark:bg-zinc-900">
        <h2 className="font-semibold">Toko Anda siap disiapkan</h2>
        <p className="mt-2 max-w-prose text-sm text-zinc-600 dark:text-zinc-400">
          Belum ada produk dan transaksi. Ringkasan omzet, peringatan stok menipis, dan grafik
          penjualan akan tampil di sini setelah katalog dan kasir aktif pada fase berikutnya.
        </p>
        {user.role === "owner" ? (
          <ol className="mt-4 list-decimal space-y-1 pl-5 text-sm">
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
            <li>Tambah kategori dan produk (Fase 2).</li>
            <li>Buka shift dan mulai berjualan (Fase 3).</li>
          </ol>
        ) : (
          <p className="mt-4 text-sm">
            Akun kasir Anda aktif. Layar kasir dan shift hadir pada fase berikutnya; hubungi pemilik
            toko bila ada kendala.
          </p>
        )}
      </section>
    </AppShell>
  );
}
