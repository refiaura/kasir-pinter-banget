import { requireOwner } from "@/lib/auth/service";
import { deleteCategory, updateCategory } from "@/lib/catalog/service";
import { getDb } from "@/lib/db/client";
import { currentUser, jsonError, readJson, str } from "@/lib/http";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const owner = requireOwner(await currentUser());
    const { id } = await params;
    const body = await readJson(request);
    const category = await updateCategory(await getDb(), owner, id, { name: str(body, "name") });
    return Response.json({ category });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const owner = requireOwner(await currentUser());
    const { id } = await params;
    await deleteCategory(await getDb(), owner, id);
    return Response.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
