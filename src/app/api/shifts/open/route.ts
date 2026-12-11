import { requireLogin } from "@/lib/auth/service";
import { getDb } from "@/lib/db/client";
import { currentUser, jsonError, readJson } from "@/lib/http";
import { openShift } from "@/lib/pos/service";

export async function POST(request: Request) {
  try {
    const user = requireLogin(await currentUser());
    const body = await readJson(request);
    const shift = await openShift(await getDb(), user, {
      openingCashIdr: typeof body.openingCashIdr === "number" ? body.openingCashIdr : Number.NaN,
    });
    return Response.json({ shift }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
