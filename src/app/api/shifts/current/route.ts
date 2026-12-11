import { requireLogin } from "@/lib/auth/service";
import { getDb } from "@/lib/db/client";
import { currentUser, jsonError } from "@/lib/http";
import { getCurrentShift } from "@/lib/pos/service";

export async function GET() {
  try {
    const user = requireLogin(await currentUser());
    return Response.json({ shift: await getCurrentShift(await getDb(), user) });
  } catch (error) {
    return jsonError(error);
  }
}
