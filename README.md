# Kasir Pinter Banget

Aplikasi kasir web untuk UMKM Indonesia (warung, kedai, toko kelontong) —
cepat di HP Android murah maupun laptop, tetap bisa berjualan saat internet putus.

- **Stack:** React + Next.js (App Router), Cloudflare Workers via OpenNext,
  Cloudflare D1 (Drizzle ORM), Cloudflare R2
- **Autentikasi:** login akun email/username + password untuk pemilik dan kasir. Tanpa PIN.
- **Status:** Fase 4 (kasbon & laporan) selesai — pelanggan + saldo
  kasbon turunan entri, jual kasbon/split kasbon, pembayaran kasbon
  sebagian masuk kas shift, pengingat WhatsApp, dashboard omzet hari ini
  - grafik 7 hari + kasbon beredar, laporan pemilik (metode bayar,
    produk terlaris, per kasir, harian), riwayat tersaring + cetak ulang
    berpenanda, void penuh dengan persetujuan pemilik. Berhenti di gerbang
    fase; Fase 5 (offline & perangkat) menunggu persetujuan.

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
modal awal, ketuk produk, bayar (termasuk kasbon untuk pelanggan
terdaftar), lalu tutup shift dengan hitung pecahan. Pelanggan, saldo
kasbon, pembayaran kasbon, dan pengingat WhatsApp dikelola di menu
**Pelanggan**; pemilik melihat omzet di **Dashboard**/**Laporan** dan
semua transaksi di **Riwayat** (cetak ulang dan void dari detail).
Pemilik mengatur batas diskon kasir dan foto QRIS toko di **Dashboard**.

Menjalankan persis seperti runtime Workers (build OpenNext + Wrangler lokal):

```bash
pnpm preview
```

## Pemeriksaan

```bash
pnpm lint
pnpm typecheck
pnpm test    # Vitest: auth + katalog + kasir + kasbon/laporan/void (D1 shim lokal)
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
