import { requireLogin, requireOwner } from "@/lib/auth/service";
import { getDb } from "@/lib/db/client";
import { currentUser, jsonError, readJson } from "@/lib/http";
import { getStoreSettings, updateStoreSettings } from "@/lib/pos/service";

export async function GET() {
  try {
    const user = requireLogin(await currentUser());
    return Response.json({ settings: await getStoreSettings(await getDb(), user) });
  } catch (error) {
    return jsonError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const owner = requireOwner(await currentUser());
    const body = await readJson(request);
    const settings = await updateStoreSettings(await getDb(), owner, {
      cashierDiscountLimitIdr:
        body.cashierDiscountLimitIdr === undefined
          ? undefined
          : typeof body.cashierDiscountLimitIdr === "number"
            ? body.cashierDiscountLimitIdr
            : Number.NaN,
      qrisPhotoKey:
        body.qrisPhotoKey === undefined
          ? undefined
          : typeof body.qrisPhotoKey === "string"
            ? body.qrisPhotoKey
            : null,
    });
    return Response.json({ settings });
  } catch (error) {
    return jsonError(error);
  }
}
