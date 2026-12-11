import { AuthError, requireOwner } from "@/lib/auth/service";
import { uploadProductPhoto } from "@/lib/catalog/photos";
import { getPhotos } from "@/lib/db/client";
import { currentUser, jsonError } from "@/lib/http";

export async function POST(request: Request) {
  try {
    const owner = requireOwner(await currentUser());
    const form = await request.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) throw new AuthError(422, "Berkas foto wajib dilampirkan.");
    const result = await uploadProductPhoto(await getPhotos(), owner, {
      bytes: await file.arrayBuffer(),
      declaredType: file.type,
    });
    return Response.json(result, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
