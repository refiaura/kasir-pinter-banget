import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { HistoryManager } from "@/components/history-manager";
import { listUsers } from "@/lib/auth/service";
import { getDb } from "@/lib/db/client";
import { currentUser } from "@/lib/http";
import { listSales } from "@/lib/pos/service";
import { defaultJakartaRange, jakartaRange } from "@/lib/reports/service";

export const dynamic = "force-dynamic";

export default async function RiwayatPage() {
  const user = await currentUser();
  if (!user) redirect("/masuk");
  const db = await getDb();
  const { from, to } = defaultJakartaRange(30);
  const range = jakartaRange(from, to);
  const [sales, users] = await Promise.all([
    listSales(db, user, { limit: 100, fromMs: range.fromMs, toMs: range.toMs }),
    user.role === "owner" ? listUsers(db, user) : Promise.resolve([]),
  ]);
  return (
    <AppShell user={user}>
      <HistoryManager initialSales={sales} users={users} isOwner={user.role === "owner"} />
    </AppShell>
  );
}
