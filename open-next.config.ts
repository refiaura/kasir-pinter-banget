import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// Adapter terkunci: OpenNext (lihat docs/DECISIONS.md D-9).
// Cache inkremental default (tanpa R2/KV) cukup untuk Fase 1; dievaluasi ulang
// saat halaman katalog/laporan butuh ISR.
export default defineCloudflareConfig({});
