import { requireLogin } from "@/lib/auth/service";
import { payKasbon, type KasbonPayMethod } from "@/lib/customers/service";
import { getDb } from "@/lib/db/client";
import { currentUser, jsonError, readJson, str } from "@/lib/http";

/** Terima pembayaran kasbon (FR-22); riwayat kasbon ada di GET pelanggan. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = requireLogin(await currentUser());
    const { id } = await params;
    const body = await readJson(request);
    const customer = await payKasbon(await getDb(), user, id, {
      amountIdr: typeof body.amountIdr === "number" ? body.amountIdr : Number.NaN,
      method: str(body, "method") as KasbonPayMethod,
      note: typeof body.note === "string" ? body.note : null,
    });
    return Response.json({ customer });
  } catch (error) {
    return jsonError(error);
  }
}
