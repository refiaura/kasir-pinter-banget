# Kasir Pinter Banget

Aplikasi kasir web untuk UMKM Indonesia (warung, kedai, toko kelontong) —
cepat di HP Android murah maupun laptop, tetap bisa berjualan saat internet putus.

- **Stack:** React + Next.js (App Router), Cloudflare Workers via OpenNext,
  Cloudflare D1 (Drizzle ORM), Cloudflare R2
- **Autentikasi:** login akun email/username + password untuk pemilik dan kasir. Tanpa PIN.
- **Status:** Fase 3 (kasir & shift) selesai — buka/tutup shift dengan
  hitung pecahan, kas masuk/keluar, layar kasir + keranjang tersimpan
  lokal, bayar tunai/QRIS manual/transfer/split, diskon berbatas izin
  kasir dengan persetujuan password pemilik, struk 58mm + WhatsApp,
  penjualan atomik idempoten. Berhenti di gerbang fase; Fase 4
  (kasbon & laporan) menunggu persetujuan.

Dokumen produk (sumber kebenaran): [docs/PRD.md](docs/PRD.md) ·
Keputusan teknis: [docs/DECISIONS.md](docs/DECISIONS.md)

## Menjalankan lokal

Prasyarat: Node.js 20+ dan pnpm 10.

```bash
pnpm install
pnpm db:migrate:local   # terapkan migrasi ke D1 lokal (Wrangler)
pnpm dev                # http://localhost:3000
```

Buka `http://localhost:3000/daftar`, buat toko sebagai pemilik, lalu buat
akun kasir di menu **Pengguna**. Kasir masuk lewat `/masuk` dengan
username + password-nya. Katalog dikelola di menu **Produk**: tambah
produk manual atau isi katalog contoh (kelontong/kedai/bangunan) saat
katalog masih kosong; stok masuk & penyesuaian dicatat dari tombol
**Stok** di tiap produk. Berjualan di menu **Kasir**: buka shift dengan
modal awal, ketuk produk, bayar, lalu tutup shift dengan hitung pecahan.
Pemilik mengatur batas diskon kasir dan foto QRIS toko di **Dashboard**.

Menjalankan persis seperti runtime Workers (build OpenNext + Wrangler lokal):

```bash
pnpm preview
```

## Pemeriksaan

```bash
pnpm lint
pnpm typecheck
pnpm test    # Vitest: auth + katalog + shift/penjualan/diskon (D1 shim lokal)
pnpm build
```

## Deploy (belum dilakukan)

`database_id` di `wrangler.jsonc` masih placeholder. Setelah login Wrangler
ke akun Cloudflare pemilik:

```bash
pnpm exec wrangler login
pnpm exec wrangler d1 create kasir-pinter-banget   # isi database_id ke wrangler.jsonc
pnpm db:migrate:remote
pnpm deploy
```
