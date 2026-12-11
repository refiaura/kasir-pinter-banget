import Link from "next/link";
import type { ReactNode } from "react";
import { LogoutButton } from "./auth-forms";
import type { SessionUser } from "@/lib/auth/service";

export function AppShell({ user, children }: { user: SessionUser; children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6">
      <header className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-lg font-bold">{user.storeName}</p>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            {user.name} · {user.role === "owner" ? "Pemilik" : "Kasir"}
          </p>
        </div>
        <nav className="flex flex-wrap items-center gap-2" aria-label="Utama">
          <Link
            href="/dashboard"
            className="flex min-h-11 items-center rounded-lg px-3 py-2 font-medium hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            Dashboard
          </Link>
          <Link
            href="/kasir"
            className="flex min-h-11 items-center rounded-lg px-3 py-2 font-medium hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            Kasir
          </Link>
          <Link
            href="/produk"
            className="flex min-h-11 items-center rounded-lg px-3 py-2 font-medium hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            Produk
          </Link>
          <Link
            href="/pelanggan"
            className="flex min-h-11 items-center rounded-lg px-3 py-2 font-medium hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            Pelanggan
          </Link>
          <Link
            href="/riwayat"
            className="flex min-h-11 items-center rounded-lg px-3 py-2 font-medium hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            Riwayat
          </Link>
          {user.role === "owner" && (
            <Link
              href="/laporan"
              className="flex min-h-11 items-center rounded-lg px-3 py-2 font-medium hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              Laporan
            </Link>
          )}
          {user.role === "owner" && (
            <Link
              href="/pengguna"
              className="flex min-h-11 items-center rounded-lg px-3 py-2 font-medium hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              Pengguna
            </Link>
          )}
          <LogoutButton />
        </nav>
      </header>
      <main className="mt-8">{children}</main>
    </div>
  );
}
