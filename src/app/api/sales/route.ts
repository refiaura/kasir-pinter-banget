import { requireLogin } from "@/lib/auth/service";
import { getDb } from "@/lib/db/client";
import { currentUser, jsonError, readJson, str } from "@/lib/http";
import { createSale, listSales, type CreateSaleInput } from "@/lib/pos/service";

export async function GET(request: Request) {
  try {
    const user = requireLogin(await currentUser());
    const params = new URL(request.url).searchParams;
    const sales = await listSales(await getDb(), user, {
      limit: Number(params.get("limit") ?? 20) || 20,
    });
    return Response.json({ sales });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = requireLogin(await currentUser());
    const body = await readJson(request);
    const approval =
      body.approval && typeof body.approval === "object"
        ? (body.approval as Record<string, unknown>)
        : null;
    const input: CreateSaleInput = {
      clientTxnId: str(body, "clientTxnId"),
      items: Array.isArray(body.items) ? (body.items as CreateSaleInput["items"]) : [],
      discountIdr: typeof body.discountIdr === "number" ? body.discountIdr : undefined,
      clientTotalIdr:
        typeof body.clientTotalIdr === "number" ? body.clientTotalIdr : Number.NaN,
      payments: Array.isArray(body.payments)
        ? (body.payments as CreateSaleInput["payments"])
        : [],
      approval: approval
        ? {
            identifier: typeof approval.identifier === "string" ? approval.identifier : "",
            password: typeof approval.password === "string" ? approval.password : "",
          }
        : null,
    };
    const sale = await createSale(await getDb(), user, input);
    return Response.json({ sale }, { status: sale.duplicate ? 200 : 201 });
  } catch (error) {
    return jsonError(error);
  }
}
