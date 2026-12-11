import { registerOwner } from "@/lib/auth/service";
import { getDb } from "@/lib/db/client";
import { jsonError, readJson, sessionCookie, str } from "@/lib/http";

export async function POST(request: Request) {
  try {
    const body = await readJson(request);
    const { user, token } = await registerOwner(await getDb(), {
      storeName: str(body, "storeName"),
      name: str(body, "name"),
      email: str(body, "email"),
      password: str(body, "password"),
    });
    return Response.json(
      { user },
      { status: 201, headers: { "Set-Cookie": sessionCookie(token) } },
    );
  } catch (error) {
    return jsonError(error);
  }
}
