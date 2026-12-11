import { requireLogin, requireOwner } from "@/lib/auth/service";
import { deleteProduct, getProduct, updateProduct, type ProductInput } from "@/lib/catalog/service";
import { getDb } from "@/lib/db/client";
import { currentUser, jsonError, readJson, str } from "@/lib/http";

function num(body: Record<string, unknown>, key: string): number {
  const value = body[key];
  return typeof value === "number" ? value : Number.NaN;
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = requireLogin(await currentUser());
    const { id } = await params;
    return Response.json({ product: await getProduct(await getDb(), user, id) });
  } catch (error) {
    return jsonError(error);
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const owner = requireOwner(await currentUser());
    const { id } = await params;
    const body = await readJson(request);
    const input: ProductInput = {
      name: str(body, "name"),
      categoryId: typeof body.categoryId === "string" && body.categoryId ? body.categoryId : null,
      priceIdr: num(body, "priceIdr"),
      costIdr: body.costIdr === undefined ? undefined : num(body, "costIdr"),
      lowStockThreshold:
        body.lowStockThreshold === undefined ? undefined : num(body, "lowStockThreshold"),
      barcode: typeof body.barcode === "string" ? body.barcode : null,
      photoKey: typeof body.photoKey === "string" ? body.photoKey : null,
    };
    const product = await updateProduct(await getDb(), owner, id, input);
    return Response.json({ product });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const owner = requireOwner(await currentUser());
    const { id } = await params;
    await deleteProduct(await getDb(), owner, id);
    return Response.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
