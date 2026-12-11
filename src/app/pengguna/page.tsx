import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { UsersManager } from "@/components/users-manager";
import { listUsers } from "@/lib/auth/service";
import { getDb } from "@/lib/db/client";
import { currentUser } from "@/lib/http";

export const dynamic = "force-dynamic";

export default async function PenggunaPage() {
  const user = await currentUser();
  if (!user) redirect("/masuk");
  // Penegakan peran di server (US-003): kasir tidak bisa membuka menu pengguna.
  if (user.role !== "owner") redirect("/dashboard");
  const users = await listUsers(await getDb(), user);
  return (
    <AppShell user={user}>
      <h1 className="text-2xl font-bold">Pengguna</h1>
      <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
        Kasir masuk dengan akunnya sendiri. Menonaktifkan akun langsung memutus sesi aktifnya.
      </p>
      <div className="mt-6">
        <UsersManager initialUsers={users} />
      </div>
    </AppShell>
  );
}
