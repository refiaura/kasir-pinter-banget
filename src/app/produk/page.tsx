import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ProductsManager } from "@/components/products-manager";
import { listCategories, listProducts } from "@/lib/catalog/service";
import { getDb } from "@/lib/db/client";
import { currentUser } from "@/lib/http";

export const dynamic = "force-dynamic";

export default async function ProdukPage() {
  const user = await currentUser();
  if (!user) redirect("/masuk");
  const db = await getDb();
  const [initial, categories] = await Promise.all([
    listProducts(db, user, { page: 1, pageSize: 24 }),
    listCategories(db, user),
  ]);
  return (
    <AppShell user={user}>
      <h1 className="text-2xl font-bold">Produk &amp; stok</h1>
      <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
        {user.role === "owner"
          ? "Kelola kategori, produk, foto, dan stok. Setiap perubahan stok tercatat di riwayat."
          : "Katalog toko untuk jualan. Perubahan produk dan stok hanya oleh pemilik."}
      </p>
      <div className="mt-6">
        <ProductsManager
          initial={initial}
          initialCategories={categories}
          isOwner={user.role === "owner"}
        />
      </div>
    </AppShell>
  );
}
