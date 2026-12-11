import { login } from "@/lib/auth/service";
import { getDb } from "@/lib/db/client";
import { jsonError, readJson, sessionCookie, str } from "@/lib/http";

export async function POST(request: Request) {
  try {
    const body = await readJson(request);
    const { user, token } = await login(
      await getDb(),
      str(body, "identifier"),
      str(body, "password"),
    );
    return Response.json({ user }, { headers: { "Set-Cookie": sessionCookie(token) } });
  } catch (error) {
    return jsonError(error);
  }
}
