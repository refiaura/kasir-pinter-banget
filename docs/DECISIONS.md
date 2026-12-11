# Catatan Keputusan Implementasi

Keputusan produk ada di [PRD.md](PRD.md) Lampiran B. File ini mencatat
keputusan teknis yang diambil saat implementasi tiap fase.

## D-9 (11 Des 2026, Fase 1): Adapter Next.js di Cloudflare = OpenNext

Spike membandingkan **vinext** (rekomendasi dokumentasi Cloudflare untuk
proyek baru, masih beta) dan **OpenNext** (`@opennextjs/cloudflare`, untuk
pemeliharaan menurut dokumentasi yang sama) memakai aplikasi Fase 1 yang sama
(5 halaman, 5 route handler, binding D1/R2).

Bukti spike di sandbox (lokal, tanpa deploy):

| Kriteria          | OpenNext 1.20.20                                                                                                                                               | vinext 1.4.8                                                                                                                                                                      |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Build             | `next build` asli + `opennextjs-cloudflare build` menghasilkan `.open-next/worker.js`                                                                          | `vinext check`: 89% kompatibel (1 isu di file test); `vite build` berhasil setelah dependensi ditambah manual                                                                     |
| Jalan lokal       | `wrangler dev` (workerd) melayani halaman + API; daftar pemilik, buat kasir, login kasir, 403 untuk kasir di `/api/users`, dashboard — semua terbukti via curl | Belum terbukti jalan dengan binding D1: `vinext init` menolak mengganti `wrangler.jsonc` yang ada dan konfigurasi hasil generate (`cloudflare.config.ts`) tidak memuat binding D1 |
| Binding & migrasi | `wrangler.jsonc` standar: D1 + R2, migrasi D1 via Wrangler (`pnpm db:migrate:local` terbukti)                                                                  | Konfigurasi pindah ke `cloudflare.config.ts` + CLI `cf`; alur migrasi D1 Wrangler di PRD harus diganti                                                                            |
| Risiko            | Adapter di atas output Next.js resmi; arah Cloudflare bisa berubah                                                                                             | Beta; mengimplementasikan ulang permukaan API Next.js di Vite, bukan menjalankan Next.js                                                                                          |

**Keputusan:** kunci **OpenNext** untuk MVP. Alasan: satu-satunya yang
terbukti ujung-ke-ujung lokal (build, runtime Workers, D1 baca/tulis, auth)
dan mempertahankan alur Wrangler yang diasumsikan PRD. Tinjau ulang bila
Cloudflare mengumumkan penghentian OpenNext atau vinext keluar dari beta;
kode aplikasi tidak bergantung adapter kecuali `src/lib/db/client.ts`
(`getCloudflareContext`) dan konfigurasi, jadi migrasi adapter terlokalisasi.

**Belum terverifikasi:** deploy ke Workers sungguhan. Wrangler di sandbox
belum terautentikasi ke akun Cloudflare pemilik, jadi tidak ada deploy dan
`database_id` di `wrangler.jsonc` masih placeholder. Langkah pemilik:
`wrangler login`, `wrangler d1 create kasir-pinter-banget`, isi
`database_id`, `pnpm db:migrate:remote`, `pnpm deploy`.

## D-10 (11 Des 2026, Fase 1): Detail auth

- Identifier login (email pemilik / username kasir) **unik global** dan
  disimpan huruf kecil, supaya login tidak ambigu antar toko. Konsekuensi:
  username kasir tidak bisa sama dengan username kasir toko lain.
- Password: PBKDF2-HMAC-SHA256 via Web Crypto, 210.000 iterasi, salt 16 byte,
  format `pbkdf2-sha256$iterasi$salt$hash`. Naikkan iterasi setelah anggaran
  CPU Workers produksi diketahui (audit keamanan sebelum rilis).
- Sesi: token acak 32 byte di cookie `kasir_session`
  (`httpOnly; Secure; SameSite=Lax`, 7 hari); database hanya menyimpan
  SHA-256 token. Logout, penonaktifan, dan reset password mencabut sesi.
- Rate limit: 5 login gagal beruntun per akun mengunci 5 menit, respons 429
  dengan `retryAfterSeconds`. Login akun nonaktif ditolak dengan pesan
  generik yang sama seperti password salah.
- `store_id` dan peran selalu dari sesi server (FR-6); test isolasi tenant
  membuktikan pemilik toko lain tidak bisa melihat/mengubah kasir toko ini.
