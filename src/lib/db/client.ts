import { getCloudflareContext } from "@opennextjs/cloudflare";
import { drizzle } from "drizzle-orm/d1";
import type { Db } from "@/lib/auth/service";

/** Binding D1 dari konteks Cloudflare (Workers maupun `next dev`). */
export async function getDb(): Promise<Db> {
  const { env } = await getCloudflareContext({ async: true });
  const db = (env as { DB?: D1Database }).DB;
  if (!db) throw new Error("Binding D1 'DB' tidak ditemukan. Periksa wrangler.jsonc.");
  return drizzle(db) as Db;
}

/** Binding R2 foto produk dari konteks Cloudflare. */
export async function getPhotos(): Promise<R2Bucket> {
  const { env } = await getCloudflareContext({ async: true });
  const bucket = (env as { PHOTOS?: R2Bucket }).PHOTOS;
  if (!bucket) throw new Error("Binding R2 'PHOTOS' tidak ditemukan. Periksa wrangler.jsonc.");
  return bucket;
}
