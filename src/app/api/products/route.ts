import { requireLogin, requireOwner } from "@/lib/auth/service";
import { createProduct, listProducts, type ProductInput } from "@/lib/catalog/service";
import { getDb } from "@/lib/db/client";
import { currentUser, jsonError, readJson, str } from "@/lib/http";

function num(body: Record<string, unknown>, key: string): number {
  const value = body[key];
  return typeof value === "number" ? value : Number.NaN;
}

function productInput(body: Record<string, unknown>): ProductInput {
  return {
    name: str(body, "name"),
    categoryId: typeof body.categoryId === "string" && body.categoryId ? body.categoryId : null,
    priceIdr: num(body, "priceIdr"),
    costIdr: body.costIdr === undefined ? undefined : num(body, "costIdr"),
    lowStockThreshold:
      body.lowStockThreshold === undefined ? undefined : num(body, "lowStockThreshold"),
    barcode: typeof body.barcode === "string" ? body.barcode : null,
    photoKey: typeof body.photoKey === "string" ? body.photoKey : null,
    initialStock: body.initialStock === undefined ? undefined : num(body, "initialStock"),
  };
}

export async function GET(request: Request) {
  try {
    const user = requireLogin(await currentUser());
    const params = new URL(request.url).searchParams;
    const result = await listProducts(await getDb(), user, {
      q: params.get("q") ?? undefined,
      categoryId: params.get("categoryId") || null,
      lowStockOnly: params.get("lowStock") === "1",
      page: Number(params.get("page") ?? 1) || 1,
      pageSize: Number(params.get("pageSize") ?? 24) || 24,
    });
    return Response.json(result);
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const owner = requireOwner(await currentUser());
    const body = await readJson(request);
    const product = await createProduct(await getDb(), owner, productInput(body));
    return Response.json({ product }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
