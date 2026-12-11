"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { PublicUser } from "@/lib/auth/service";
import { ErrorBox, Field, SubmitButton } from "./ui";

async function api(method: string, body: Record<string, unknown>) {
  const res = await fetch("/api/users", {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(data.error ?? "Terjadi kesalahan. Coba lagi.");
}

export function UsersManager({ initialUsers }: { initialUsers: PublicUser[] }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Terjadi kesalahan. Coba lagi.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <ErrorBox message={error} />
      <section className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
        <h2 className="font-semibold">Tambah akun kasir</h2>
        <form
          className="mt-4 grid gap-4 sm:grid-cols-3"
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            const target = e.currentTarget;
            void run(async () => {
              await api("POST", {
                name: String(form.get("name") ?? ""),
                identifier: String(form.get("identifier") ?? ""),
                password: String(form.get("password") ?? ""),
              });
              target.reset();
            });
          }}
        >
          <Field label="Nama kasir" name="name" required placeholder="Budi" />
          <Field label="Username/email" name="identifier" required placeholder="budi" />
          <Field
            label="Password awal (min. 8)"
            name="password"
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
          />
          <div className="sm:col-span-3">
            <SubmitButton busy={busy}>Buat akun kasir</SubmitButton>
          </div>
        </form>
      </section>

      <section className="overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        <h2 className="border-b border-zinc-200 px-5 py-4 font-semibold dark:border-zinc-800">
          Pengguna toko
        </h2>
        <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
          {initialUsers.map((u) => (
            <li key={u.id} className="flex flex-wrap items-center gap-3 px-5 py-4">
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {u.name}{" "}
                  <span className="ml-1 rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-semibold dark:bg-zinc-800">
                    {u.role === "owner" ? "Pemilik" : "Kasir"}
                  </span>
                  {!u.isActive && (
                    <span className="ml-1 rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-800 dark:bg-red-950 dark:text-red-200">
                      Nonaktif
                    </span>
                  )}
                </p>
                <p className="truncate text-sm text-zinc-600 dark:text-zinc-400">
                  {u.emailOrUsername}
                </p>
              </div>
              {u.role === "cashier" && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    className="min-h-11 rounded-lg border border-zinc-300 px-3 py-2 text-sm font-medium hover:bg-zinc-100 disabled:opacity-60 dark:border-zinc-700 dark:hover:bg-zinc-800"
                    onClick={() => {
                      const password = window.prompt(
                        `Password baru untuk ${u.name} (minimal 8 karakter):`,
                      );
                      if (password) void run(() => api("PATCH", { userId: u.id, password }));
                    }}
                  >
                    Reset password
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    className="min-h-11 rounded-lg border border-zinc-300 px-3 py-2 text-sm font-medium hover:bg-zinc-100 disabled:opacity-60 dark:border-zinc-700 dark:hover:bg-zinc-800"
                    onClick={() =>
                      void run(() => api("PATCH", { userId: u.id, isActive: !u.isActive }))
                    }
                  >
                    {u.isActive ? "Nonaktifkan" : "Aktifkan"}
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
