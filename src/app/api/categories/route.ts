import { requireLogin, requireOwner } from "@/lib/auth/service";
import { createCategory, listCategories } from "@/lib/catalog/service";
import { getDb } from "@/lib/db/client";
import { currentUser, jsonError, readJson, str } from "@/lib/http";

export async function GET() {
  try {
    const user = requireLogin(await currentUser());
    return Response.json({ categories: await listCategories(await getDb(), user) });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const owner = requireOwner(await currentUser());
    const body = await readJson(request);
    const category = await createCategory(await getDb(), owner, { name: str(body, "name") });
    return Response.json({ category }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
