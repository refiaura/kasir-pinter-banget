import { cookies } from "next/headers";
import { logout, SESSION_COOKIE } from "@/lib/auth/service";
import { getDb } from "@/lib/db/client";
import { clearedSessionCookie, jsonError } from "@/lib/http";

export async function POST() {
  try {
    await logout(await getDb(), (await cookies()).get(SESSION_COOKIE)?.value);
    return Response.json({ ok: true }, { headers: { "Set-Cookie": clearedSessionCookie() } });
  } catch (error) {
    return jsonError(error);
  }
}
