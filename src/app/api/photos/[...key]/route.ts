import { requireLogin } from "@/lib/auth/service";
import { getProductPhoto } from "@/lib/catalog/photos";
import { getPhotos } from "@/lib/db/client";
import { currentUser, jsonError } from "@/lib/http";

export async function GET(_request: Request, { params }: { params: Promise<{ key: string[] }> }) {
  try {
    const user = requireLogin(await currentUser());
    const { key } = await params;
    const photo = await getProductPhoto(await getPhotos(), user, key.join("/"));
    return new Response(photo.body, {
      headers: {
        "Content-Type": photo.contentType,
        "Cache-Control": "private, max-age=86400",
      },
    });
  } catch (error) {
    return jsonError(error);
  }
}
