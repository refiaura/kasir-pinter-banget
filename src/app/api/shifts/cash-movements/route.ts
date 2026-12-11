import { requireLogin } from "@/lib/auth/service";
import { getDb } from "@/lib/db/client";
import { currentUser, jsonError, readJson, str } from "@/lib/http";
import { recordCashMovement } from "@/lib/pos/service";

export async function POST(request: Request) {
  try {
    const user = requireLogin(await currentUser());
    const body = await readJson(request);
    const result = await recordCashMovement(await getDb(), user, {
      kind: str(body, "kind") as "in" | "out",
      amountIdr: typeof body.amountIdr === "number" ? body.amountIdr : Number.NaN,
      note: str(body, "note"),
    });
    return Response.json(result, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
