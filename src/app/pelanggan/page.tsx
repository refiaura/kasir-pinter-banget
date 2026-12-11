import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { CustomersManager } from "@/components/customers-manager";
import { listCustomers } from "@/lib/customers/service";
import { getDb } from "@/lib/db/client";
import { currentUser } from "@/lib/http";

export const dynamic = "force-dynamic";

export default async function PelangganPage() {
  const user = await currentUser();
  if (!user) redirect("/masuk");
  const customers = await listCustomers(await getDb(), user);
  return (
    <AppShell user={user}>
      <CustomersManager initialCustomers={customers} />
    </AppShell>
  );
}
