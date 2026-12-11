import { createCashier, listUsers, requireOwner, updateCashier } from "@/lib/auth/service";
import { getDb } from "@/lib/db/client";
import { currentUser, jsonError, readJson, str } from "@/lib/http";

export async function GET() {
  try {
    const owner = requireOwner(await currentUser());
    return Response.json({ users: await listUsers(await getDb(), owner) });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const owner = requireOwner(await currentUser());
    const body = await readJson(request);
    const user = await createCashier(await getDb(), owner, {
      name: str(body, "name"),
      identifier: str(body, "identifier"),
      password: str(body, "password"),
    });
    return Response.json({ user }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const owner = requireOwner(await currentUser());
    const body = await readJson(request);
    const user = await updateCashier(await getDb(), owner, {
      userId: str(body, "userId"),
      isActive: typeof body.isActive === "boolean" ? body.isActive : undefined,
      password: typeof body.password === "string" ? body.password : undefined,
    });
    return Response.json({ user });
  } catch (error) {
    return jsonError(error);
  }
}
