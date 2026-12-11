import { requireLogin } from "@/lib/auth/service";
import { createCustomer, listCustomers } from "@/lib/customers/service";
import { getDb } from "@/lib/db/client";
import { currentUser, jsonError, readJson, str } from "@/lib/http";

export async function GET(request: Request) {
  try {
    const user = requireLogin(await currentUser());
    const params = new URL(request.url).searchParams;
    const customers = await listCustomers(await getDb(), user, {
      q: params.get("q") ?? undefined,
      onlyWithBalance: params.get("withBalance") === "1",
    });
    return Response.json({ customers });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = requireLogin(await currentUser());
    const body = await readJson(request);
    const customer = await createCustomer(await getDb(), user, {
      name: str(body, "name"),
      whatsapp: typeof body.whatsapp === "string" ? body.whatsapp : null,
    });
    return Response.json({ customer }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
