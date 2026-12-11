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

## D-11 (11 Des 2026, Fase 2): Pencarian produk fuzzy tanpa FTS5

Pencarian toleran salah ketik (FR-8) tidak memakai FTS5 trigram D1.
Nama produk disimpan ternormalisasi (`name_normalized`); kandidat katalog
toko diambil dari D1 (tersaring kategori/stok menipis di SQL) lalu diberi
skor di aplikasi: barcode persis > nama persis > awalan > substring >
kemiripan trigram Dice per kata (ambang 0,35, menangkap huruf tertukar
seperti "indomei" -> "Indomie"). Alasan: portabel persis sama di D1 asli
dan shim test, perilaku typo terukur, dan katalog UMKM kecil. Bukti:
test katalog 300 produk, cari "indomi" 13–43 ms di sandbox (target
< 100 ms); demo workerd lokal "indomei" menemukan kedua produk Indomie.
Tinjau ulang (FTS5/indeks trigram) bila katalog per toko melewati
puluhan ribu produk.

## D-12 (11 Des 2026, Fase 2): Foto produk R2 terproteksi sesi

Foto diunggah ke bucket R2 `PHOTOS` dengan kunci
`stores/{storeId}/products/{uuid}.{ext}`; klien mengompres jadi WebP
maks 800px, server memvalidasi magic bytes (JPG/PNG/WebP) dan ukuran
maks 2 MB (413/415 sesuai kontrak API). Gagal unggah tidak menggagalkan
simpan produk (US-004). Foto diserve lewat `GET /api/photos/...` yang
wajib login dan menolak kunci milik toko lain (404), bukan URL publik
R2 — isolasi tenant berlaku juga untuk foto. Terbukti di workerd lokal
(unggah 201, serve 200 image/png, tanpa login 401). Ambang stok
menipis: stok <= ambang ditandai menipis (FR-10). Mutasi stok adalah
satu-satunya jalan mengubah stok; edit produk tidak menyentuh stok.

## D-13 (11 Des 2026, Fase 3): Diskon & persetujuan pemilik tanpa PIN

- Batas diskon kasir adalah nominal rupiah per transaksi di pengaturan
  toko (`stores.cashier_discount_limit_idr`, default Rp5.000), diubah
  pemilik di Dashboard. Diskon di dalam batas langsung berlaku tercatat;
  pemilik sendiri tidak dibatasi.
- Diskon di atas batas: pemilik memasukkan email + password akunnya di
  layar kasir. Password hanya diverifikasi (PBKDF2), tidak disimpan dan
  tidak masuk log/audit; yang tercatat besaran diskon, kasir pemberi, dan
  akun pemilik penyetuju (`sales.discount_approved_by` + audit
  `sales.create`). Percobaan persetujuan gagal memakai rate limit akun
  pemilik yang sama seperti login (5 gagal → kunci 5 menit), jadi password
  pemilik tidak bisa ditebak lewat jalur ini. Alternatif pengajuan yang
  disetujui dari perangkat pemilik ditunda: butuh notifikasi/antrean
  persetujuan yang belum ada di MVP, dan kasir tidak boleh menunggu.
- Foto QRIS toko disimpan di R2 (`stores.qris_photo_key`, unggah pemilik di
  Dashboard) dan ditampilkan di dialog bayar QRIS; kasir menandai lunas
  setelah melihat bukti (QRIS manual, D-6 PRD).

## D-14 (11 Des 2026, Fase 3): Penjualan atomik & anti stok minus di D1

- Satu penjualan = satu batch D1 (sale, sale_items, payments, pengurangan
  stok, mutasi stok `sale`, audit). Gagal di tengah = semua batal.
- Stok dikurangi `stock = stock - qty`; trigger
  `products_stock_nonnegative_*` (migrasi 0002) RAISE(ABORT) bila hasil
  negatif, membatalkan seluruh batch — penjualan paralel yang kalah
  balapan stok tidak tercatat dan menerima 409. Trigger dipilih atas
  CHECK karena CHECK memaksa rebuild tabel `products` yang dirujuk
  foreign key dan migrasi gagal di database berisi data (terbukti di D1
  lokal). `stock_after` mutasi dibaca via subquery sesudah pengurangan di
  batch yang sama, jadi akurat walau paralel.
- Idempoten: unik `(store_id, client_txn_id)`; pengiriman ulang
  mengembalikan transaksi lama (200, `duplicate: true`), termasuk balapan
  dua submit bersamaan (yang kalah membaca transaksi pemenang).
- Nomor struk `INV-YYYYMMDD-NNNN` per toko per hari Asia/Jakarta dari
  `receipt_counters` dengan upsert atomik satu statement; nomor bisa
  berlubang bila batch penjualan sesudahnya gagal — diterima, nomor tidak
  pernah dobel. Total selalu dihitung ulang server dari harga tersimpan;
  total klien yang beda ditolak 422. Metode kasbon ditolak sampai Fase 4.
- Pemilik boleh membuka shift dan bertransaksi atas akunnya sendiri
  (matriks izin PRD); satu shift terbuka per akun ditegakkan indeks unik
  parsial. Kas diharapkan = modal + pembayaran tunai (bagian tunai saja
  pada split) + kas masuk − kas keluar.

## D-15 (11 Des 2026, Fase 4): Kasbon, laporan, dan void

- Saldo kasbon adalah **turunan entri** `kasbon_entries`
  (charge − payment − void), tidak ada kolom saldo di `customers` yang
  bisa drift. Entri `void` membalik charge penjualan yang di-void
  (kamus data PRD menyebut charge/payment; void ditambah supaya
  pembalikan tidak menyamar sebagai pembayaran pelanggan).
- Split kasbon + metode lain **diizinkan**: bagian kasbon menjadi charge,
  sisanya pembayaran biasa; pelanggan terdaftar wajib bila ada bagian
  kasbon berapa pun. Di dialog bayar, saldo pelanggan tampil sebelum
  kasbon baru ditambahkan (US-012).
- Pembayaran kasbon **tunai wajib shift terbuka pelaku** dan dicatat
  sebagai kas masuk di shift itu, supaya kas diharapkan saat tutup shift
  cocok dengan laci. QRIS/transfer tidak butuh shift. Pembayaran melebihi
  saldo ditolak 422; pelanggan bersaldo tidak bisa dihapus.
- Nomor WhatsApp dinormalisasi ke format 62… (08…/8…/+62… diterima);
  pengingat adalah tautan `wa.me` berpesan terisi nama, saldo, nama toko.
- Void: pemilik langsung, kasir hanya transaksinya sendiri dengan
  persetujuan email+password pemilik (D-13). Alasan wajib. Klaim status
  void atomik (`UPDATE ... WHERE status='completed'`) mencegah stok
  kembali dua kali pada void dobel bersamaan; kegagalan batch sesudah
  klaim memulihkan status. Kas: shift asal masih terbuka → kas
  diharapkan turun otomatis (ringkasan shift hanya menghitung penjualan
  completed); shift asal sudah tutup → uang tunai dicatat kas keluar di
  shift terbuka pelaku void bila ada, bila tidak ada hanya audit log yang
  mencatat dan uang dikeluarkan pemilik di luar shift. Void kasbon yang
  sudah dibayar sebagian ditolak 409 (refund sebagian di luar lingkup),
  supaya saldo tidak negatif.
- Laporan pemilik (kasir 403 di server) memakai batas hari Asia/Jakarta
  (UTC+7 tetap) atas cap waktu UTC; omzet harian dikelompokkan dari
  `receipt_date` Jakarta dan hari kosong tampil nol. Transaksi void
  dikecualikan dari omzet/metode/produk/kasir dan dilaporkan terpisah.
  Angka laporan dan riwayat berasal dari tabel yang sama.
