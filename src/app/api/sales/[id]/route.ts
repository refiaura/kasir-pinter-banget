import { requireLogin } from "@/lib/auth/service";
import { getDb } from "@/lib/db/client";
import { currentUser, jsonError } from "@/lib/http";
import { getSale } from "@/lib/pos/service";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = requireLogin(await currentUser());
    const { id } = await params;
    return Response.json({ sale: await getSale(await getDb(), user, id) });
  } catch (error) {
    return jsonError(error);
  }
}
