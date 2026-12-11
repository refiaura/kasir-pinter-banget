import { cookies } from "next/headers";
import { AuthError, SESSION_COOKIE, SESSION_TTL_MS, type SessionUser } from "@/lib/auth/service";
import { getDb } from "@/lib/db/client";
import { getSessionUser } from "@/lib/auth/service";

export function jsonError(error: unknown): Response {
  if (error instanceof AuthError) {
    return Response.json(
      {
        error: error.message,
        ...(error.retryAfterSeconds ? { retryAfterSeconds: error.retryAfterSeconds } : {}),
        ...(error.fields ? { fields: error.fields } : {}),
      },
      { status: error.status },
    );
  }
  console.error(error);
  return Response.json({ error: "Terjadi kesalahan di server. Coba lagi." }, { status: 500 });
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  try {
    const body = (await request.json()) as unknown;
    if (body && typeof body === "object") return body as Record<string, unknown>;
  } catch {
    // jatuh ke objek kosong; validasi per kolom yang menolak
  }
  return {};
}

export function str(body: Record<string, unknown>, key: string): string {
  const value = body[key];
  return typeof value === "string" ? value : "";
}

/** Cookie sesi: httpOnly, Secure, SameSite=Lax (PRD Bagian 8). */
export function sessionCookie(token: string): string {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`;
}

export function clearedSessionCookie(): string {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

export async function currentUser(): Promise<SessionUser | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return getSessionUser(await getDb(), token);
}
