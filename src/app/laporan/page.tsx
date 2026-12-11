import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ReportsManager } from "@/components/reports-manager";
import { getDb } from "@/lib/db/client";
import { currentUser } from "@/lib/http";
import { defaultJakartaRange, getReport } from "@/lib/reports/service";

export const dynamic = "force-dynamic";

export default async function LaporanPage() {
  const user = await currentUser();
  if (!user) redirect("/masuk");
  // Laporan hanya pemilik (matriks izin); kasir diarahkan ke riwayatnya.
  if (user.role !== "owner") redirect("/riwayat");
  const { from, to } = defaultJakartaRange(30);
  const report = await getReport(await getDb(), user, { from, to });
  return (
    <AppShell user={user}>
      <ReportsManager initialReport={report} />
    </AppShell>
  );
}
