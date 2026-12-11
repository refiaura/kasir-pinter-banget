import { requireLogin } from "@/lib/auth/service";
import { getDb } from "@/lib/db/client";
import { currentUser, jsonError, readJson } from "@/lib/http";
import { closeShift } from "@/lib/pos/service";

export async function POST(request: Request) {
  try {
    const user = requireLogin(await currentUser());
    const body = await readJson(request);
    const denominations =
      body.denominations && typeof body.denominations === "object"
        ? (body.denominations as Record<string, number>)
        : {};
    const shift = await closeShift(await getDb(), user, { denominations });
    return Response.json({ shift });
  } catch (error) {
    return jsonError(error);
  }
}
