import { requireLogin } from "@/lib/auth/service";
import { deleteCustomer, getCustomer, updateCustomer } from "@/lib/customers/service";
import { getDb } from "@/lib/db/client";
import { currentUser, jsonError, readJson, str } from "@/lib/http";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = requireLogin(await currentUser());
    const { id } = await params;
    return Response.json({ customer: await getCustomer(await getDb(), user, id) });
  } catch (error) {
    return jsonError(error);
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = requireLogin(await currentUser());
    const { id } = await params;
    const body = await readJson(request);
    const customer = await updateCustomer(await getDb(), user, id, {
      name: str(body, "name"),
      whatsapp: typeof body.whatsapp === "string" ? body.whatsapp : null,
    });
    return Response.json({ customer });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = requireLogin(await currentUser());
    const { id } = await params;
    await deleteCustomer(await getDb(), user, id);
    return Response.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
