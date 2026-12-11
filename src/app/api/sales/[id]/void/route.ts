import { requireLogin } from "@/lib/auth/service";
import { getDb } from "@/lib/db/client";
import { currentUser, jsonError, readJson, str } from "@/lib/http";
import { voidSale } from "@/lib/pos/service";

/** Void transaksi (FR-26): pemilik langsung, kasir dengan persetujuan pemilik. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = requireLogin(await currentUser());
    const { id } = await params;
    const body = await readJson(request);
    const approval =
      body.approval && typeof body.approval === "object"
        ? (body.approval as Record<string, unknown>)
        : null;
    const sale = await voidSale(await getDb(), user, id, {
      reason: str(body, "reason"),
      approval: approval
        ? {
            identifier: typeof approval.identifier === "string" ? approval.identifier : "",
            password: typeof approval.password === "string" ? approval.password : "",
          }
        : null,
    });
    return Response.json({ sale });
  } catch (error) {
    return jsonError(error);
  }
}
