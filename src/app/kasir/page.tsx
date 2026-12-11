import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { KasirManager } from "@/components/kasir-manager";
import { listCategories, listProducts } from "@/lib/catalog/service";
import { getDb } from "@/lib/db/client";
import { currentUser } from "@/lib/http";
import { getCurrentShift, getStoreSettings } from "@/lib/pos/service";

export const dynamic = "force-dynamic";

export default async function KasirPage() {
  const user = await currentUser();
  if (!user) redirect("/masuk");
  const db = await getDb();
  const [initialProducts, categories, shift, settings] = await Promise.all([
    listProducts(db, user, { page: 1, pageSize: 48 }),
    listCategories(db, user),
    getCurrentShift(db, user),
    getStoreSettings(db, user),
  ]);
  return (
    <AppShell user={user}>
      <h1 className="text-2xl font-bold">Kasir</h1>
      <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
        Buka shift, ketuk produk, lalu bayar tunai, QRIS, transfer, kasbon, atau split.
      </p>
      <div className="mt-6">
        <KasirManager
          initialProducts={initialProducts}
          initialCategories={categories}
          initialShift={shift}
          settings={settings}
          isOwner={user.role === "owner"}
          cartStorageKey={`kasir-cart-${user.storeId}-${user.id}`}
        />
      </div>
    </AppShell>
  );
}
