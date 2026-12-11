import { requireLogin, requireOwner } from "@/lib/auth/service";
import { listStockMovements, recordStockMovement } from "@/lib/catalog/service";
import { getDb } from "@/lib/db/client";
import { currentUser, jsonError, readJson, str } from "@/lib/http";

export async function GET(request: Request) {
  try {
    const user = requireLogin(await currentUser());
    const params = new URL(request.url).searchParams;
    const movements = await listStockMovements(await getDb(), user, {
      productId: params.get("productId") ?? undefined,
      limit: Number(params.get("limit") ?? 50) || 50,
    });
    return Response.json({ movements });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const owner = requireOwner(await currentUser());
    const body = await readJson(request);
    const result = await recordStockMovement(await getDb(), owner, {
      productId: str(body, "productId"),
      kind: str(body, "kind") as "purchase" | "adjustment",
      qty: typeof body.qty === "number" ? body.qty : Number.NaN,
      costIdr: typeof body.costIdr === "number" ? body.costIdr : null,
      reason: typeof body.reason === "string" ? body.reason : null,
    });
    return Response.json(result, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
