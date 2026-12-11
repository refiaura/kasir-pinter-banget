import { AuthError, type SessionUser } from "@/lib/auth/service";

/**
 * Foto produk di R2 (FR-7, kontrak /api/uploads).
 * Klien mengompres foto jadi WebP kecil sebelum unggah; server tetap
 * memvalidasi tipe (magic bytes) dan ukuran. Kunci objek berawalan
 * stores/{storeId}/ supaya foto toko lain tidak bisa diakses/diunggah.
 */

export const MAX_PHOTO_BYTES = 2 * 1024 * 1024; // 2 MB

export interface PhotoBucket {
  put(
    key: string,
    value: ArrayBuffer,
    options?: { httpMetadata?: { contentType?: string } },
  ): Promise<unknown>;
  get(key: string): Promise<{
    body: ReadableStream;
    httpMetadata?: { contentType?: string };
  } | null>;
}

const TYPES: { ext: string; contentType: string; matches: (b: Uint8Array) => boolean }[] = [
  {
    ext: "jpg",
    contentType: "image/jpeg",
    matches: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  },
  {
    ext: "png",
    contentType: "image/png",
    matches: (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  },
  {
    ext: "webp",
    contentType: "image/webp",
    matches: (b) =>
      String.fromCharCode(...b.slice(0, 4)) === "RIFF" &&
      String.fromCharCode(...b.slice(8, 12)) === "WEBP",
  },
];

export function detectPhotoType(bytes: Uint8Array) {
  return TYPES.find((t) => bytes.length >= 12 && t.matches(bytes)) ?? null;
}

export async function uploadProductPhoto(
  bucket: PhotoBucket,
  owner: SessionUser,
  file: { bytes: ArrayBuffer; declaredType?: string },
): Promise<{ photoKey: string; photoUrl: string }> {
  if (file.bytes.byteLength === 0) throw new AuthError(422, "Berkas foto kosong.");
  if (file.bytes.byteLength > MAX_PHOTO_BYTES)
    throw new AuthError(413, "Foto terlalu besar. Maksimal 2 MB setelah dikompres.");
  const type = detectPhotoType(new Uint8Array(file.bytes));
  if (!type) throw new AuthError(415, "Tipe foto tidak didukung. Pakai JPG, PNG, atau WebP.");
  const photoKey = `stores/${owner.storeId}/products/${crypto.randomUUID()}.${type.ext}`;
  await bucket.put(photoKey, file.bytes, { httpMetadata: { contentType: type.contentType } });
  return { photoKey, photoUrl: `/api/photos/${photoKey}` };
}

/** Ambil foto hanya bila kuncinya milik toko pengguna yang login. */
export async function getProductPhoto(
  bucket: PhotoBucket,
  user: SessionUser,
  key: string,
): Promise<{ body: ReadableStream; contentType: string }> {
  if (!key.startsWith(`stores/${user.storeId}/`)) throw new AuthError(404, "Foto tidak ditemukan.");
  const object = await bucket.get(key);
  if (!object) throw new AuthError(404, "Foto tidak ditemukan.");
  return {
    body: object.body,
    contentType: object.httpMetadata?.contentType ?? "application/octet-stream",
  };
}
