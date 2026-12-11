import { requireOwner } from "@/lib/auth/service";
import { seedCatalog } from "@/lib/catalog/service";
import type { SeedTemplateId } from "@/lib/catalog/seed-data";
import { getDb } from "@/lib/db/client";
import { currentUser, jsonError, readJson, str } from "@/lib/http";

export async function POST(request: Request) {
  try {
    const owner = requireOwner(await currentUser());
    const body = await readJson(request);
    const result = await seedCatalog(await getDb(), owner, str(body, "template") as SeedTemplateId);
    return Response.json(result, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
