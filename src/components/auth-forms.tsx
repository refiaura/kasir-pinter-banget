"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ErrorBox, Field, SubmitButton } from "./ui";

async function postJson(url: string, body: Record<string, string>) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    retryAfterSeconds?: number;
  };
  if (!res.ok) {
    const suffix = data.retryAfterSeconds
      ? ` Coba lagi dalam ${Math.ceil(data.retryAfterSeconds / 60)} menit.`
      : "";
    throw new Error((data.error ?? "Terjadi kesalahan. Coba lagi.") + suffix);
  }
  return data;
}

function Shell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-4 py-10">
      <h1 className="text-2xl font-bold">Kasir Pinter Banget</h1>
      <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{title}</p>
      <div className="mt-6 rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        {children}
      </div>
    </main>
  );
}

export function RegisterForm() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Shell title="Daftar sebagai pemilik dan buat toko Anda.">
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          const form = new FormData(e.currentTarget);
          try {
            await postJson("/api/auth/register", {
              storeName: String(form.get("storeName") ?? ""),
              name: String(form.get("name") ?? ""),
              email: String(form.get("email") ?? ""),
              password: String(form.get("password") ?? ""),
            });
            router.push("/dashboard");
            router.refresh();
          } catch (err) {
            setError(err instanceof Error ? err.message : "Terjadi kesalahan. Coba lagi.");
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field
          label="Nama toko"
          name="storeName"
          required
          autoComplete="organization"
          placeholder="Warung Berkah"
        />
        <Field
          label="Nama pemilik"
          name="name"
          required
          autoComplete="name"
          placeholder="Nama Anda"
        />
        <Field
          label="Email"
          name="email"
          type="email"
          required
          autoComplete="email"
          placeholder="anda@email.com"
        />
        <Field
          label="Password (minimal 8 karakter)"
          name="password"
          type="password"
          required
          minLength={8}
          autoComplete="new-password"
        />
        <ErrorBox message={error} />
        <SubmitButton busy={busy}>Daftar dan buat toko</SubmitButton>
      </form>
      <p className="mt-4 text-center text-sm">
        Sudah punya akun?{" "}
        <Link
          href="/masuk"
          className="font-semibold text-emerald-700 underline dark:text-emerald-400"
        >
          Masuk
        </Link>
      </p>
    </Shell>
  );
}

export function LoginForm() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Shell title="Masuk dengan akun pemilik atau kasir Anda.">
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          const form = new FormData(e.currentTarget);
          try {
            await postJson("/api/auth/login", {
              identifier: String(form.get("identifier") ?? ""),
              password: String(form.get("password") ?? ""),
            });
            router.push("/dashboard");
            router.refresh();
          } catch (err) {
            setError(err instanceof Error ? err.message : "Terjadi kesalahan. Coba lagi.");
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field
          label="Email atau username"
          name="identifier"
          required
          autoComplete="username"
          placeholder="anda@email.com atau username kasir"
        />
        <Field
          label="Password"
          name="password"
          type="password"
          required
          autoComplete="current-password"
        />
        <ErrorBox message={error} />
        <SubmitButton busy={busy}>Masuk</SubmitButton>
      </form>
      <p className="mt-4 text-center text-sm">
        Pemilik toko baru?{" "}
        <Link
          href="/daftar"
          className="font-semibold text-emerald-700 underline dark:text-emerald-400"
        >
          Daftar
        </Link>
      </p>
    </Shell>
  );
}

export function LogoutButton() {
  const router = useRouter();
  return (
    <button
      type="button"
      className="min-h-11 rounded-lg border border-zinc-300 px-4 py-2 font-medium hover:bg-zinc-100 focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:outline-none dark:border-zinc-700 dark:hover:bg-zinc-800"
      onClick={async () => {
        await fetch("/api/auth/logout", { method: "POST" });
        router.push("/masuk");
        router.refresh();
      }}
    >
      Keluar
    </button>
  );
}
