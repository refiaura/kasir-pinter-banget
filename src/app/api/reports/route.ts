import { requireOwner } from "@/lib/auth/service";
import { getDb } from "@/lib/db/client";
import { currentUser, jsonError } from "@/lib/http";
import { getReport } from "@/lib/reports/service";
import { jakartaDate } from "@/lib/pos/service";

/** Laporan pemilik (FR-24); kasir ditolak 403 di server. */
export async function GET(request: Request) {
  try {
    const user = requireOwner(await currentUser());
    const params = new URL(request.url).searchParams;
    const to = params.get("to") ?? jakartaDate(Date.now());
    const from = params.get("from") ?? jakartaDate(Date.now() - 29 * 24 * 60 * 60 * 1000);
    const report = await getReport(await getDb(), user, { from, to });
    return Response.json({ report });
  } catch (error) {
    return jsonError(error);
  }
}
