# PRD — Kasir Pinter Banget

| | |
|---|---|
| Versi | 0.3 |
| Tanggal | 11 Desember 2026 |
| Status | **Draf v0.3 — repo publik dibuat dan PRD ini di-push 11 Des 2026 atas persetujuan refi.** Implementasi belum dimulai; menunggu persetujuan Fase 1 |
| Pemilik dokumen | refi |
| Stack terkunci | React + Next.js, Cloudflare Workers, Cloudflare D1, Cloudflare R2 |
| Autentikasi terkunci | **Login akun email/username + password untuk semua pengguna. Tanpa PIN.** |
| Tujuan dokumen | Sumber kebenaran produk di `docs/PRD.md` |

**Riwayat perubahan**

| Versi | Tanggal | Perubahan |
|---|---|---|
| 0.1 | 11 Des 2026 | Draf awal: ringkasan, peran, alur, kebutuhan, fase |
| 0.2 | 11 Des 2026 | Tulis ulang profesional: US/FR bernomor, diagram Mermaid, matriks izin dan ketertelusuran, bisnis, kepatuhan PDP, analitik, threat model, operasional. Tersimpan sebagai `PRD-v1.md` |
| 0.3 | 11 Des 2026 | Tulis ulang dari awal mengikuti skill `refi_prd` terbaru: 16 bagian berurutan, 10 diagram (flowchart berbentuk proses/keputusan/terminator), tiap diagram juga dirender sebagai gambar SVG di folder `diagrams/` dan ditautkan dari dokumen, validasi otomatis + parse/render Mermaid asli |

> Cara membaca diagram: blok `mermaid` di dokumen ini ter-render otomatis di GitHub.
> Bila dibuka sebagai teks biasa, klik tautan **Gambar:** di bawah tiap blok untuk
> melihat hasil render SVG-nya. Blok Mermaid adalah sumber yang bisa diedit;
> gambar adalah hasil render dari blok yang sama.

## 1. Ringkasan dan masalah

Kasir Pinter Banget adalah aplikasi kasir web untuk UMKM Indonesia — warung,
kedai, dan toko kelontong — yang cepat di HP Android murah maupun laptop, dan
tetap bisa berjualan saat internet putus. Pemilik dan kasir sama-sama masuk
dengan akun login masing-masing; tidak ada PIN dan tidak ada registrasi
perangkat sebagai syarat masuk.

**Masalahnya.** Pencatatan manual membuat stok tidak akurat, kasbon tercecer di
buku yang berbeda-beda, dan pemilik tidak tahu omzet hari ini tanpa menghitung
ulang. Cara hari ini yang umum: buku tulis dan ingatan, kalkulator, atau
aplikasi kasir yang berat di HP murah, wajib online, atau rumit untuk pengguna
non-teknis. Akibatnya transaksi lambat saat ramai, selisih kas tidak ketahuan
sumbernya, kasbon lupa ditagih, dan keputusan restok diambil dari ingatan.
Masalah ini terjadi setiap hari berjualan, dan kerugiannya menumpuk diam-diam.

**Alternatif yang dipertimbangkan**

| Alternatif | Kenapa tidak dipilih sebagai arah utama |
|---|---|
| Tetap manual (buku + kalkulator) | Tidak menyelesaikan stok, kasbon, dan omzet; ini masalahnya, bukan solusinya |
| Aplikasi kasir komersial yang sudah ada | Asumsi: sebagian wajib online, berbayar, atau berat di perangkat murah; belum diriset mendalam — lihat pertanyaan terbuka Q-3 |
| Membangun sendiri (dipilih) | Kontrol penuh atas offline, kecepatan di HP murah, dan biaya jalan di Cloudflare; risikonya waktu bangun dan pemeliharaan ditanggung sendiri |

## 2. Tujuan dan metrik keberhasilan

Tujuan: transaksi tunai selesai dalam hitungan detik; stok, kasbon, dan kas
shift selalu bisa ditelusuri ke transaksi penyebabnya; tetap bisa jualan
offline tanpa data hilang atau dobel; pemilik melihat omzet dan stok menipis
tanpa rekap manual.

| Metrik | Target | Cara ukur | Sumber data | Kapan dievaluasi |
|---|---|---|---|---|
| Waktu transaksi tunai (buka keranjang → struk tampil) | Median < 30 detik | Event `sale_completed`, properti `duration_ms` | Analitik aplikasi (Bagian 14) | Akhir minggu ke-2 pilot |
| Transaksi offline hilang/dobel | 0 | Rekonsiliasi `client_txn_id` antrean lokal vs data server | Laporan rekonsiliasi sinkronisasi | Setiap hari pilot |
| Selisih kas shift tak terjelaskan | Turun dibanding pencatatan manual | Laporan selisih shift, dinilai pemilik toko pilot | Data shift | Tiap akhir minggu pilot |
| Toko pilot aktif berjualan | ≥ 5 hari/minggu setelah minggu pertama | Event `shift_opened` per toko per hari | Analitik aplikasi | Akhir pilot (Fase 6) |

Metrik di atas mengukur hasil untuk pengguna, bukan aktivitas tim. Jumlah fitur
yang dirilis bukan metrik keberhasilan.

## 3. Persona dan peran

- **Pemilik** — mendaftar pertama kali, membuat toko, mengelola produk, stok,
  harga, dan akun kasir; melihat laporan; menyetujui diskon besar dan void.
  Pekerjaannya: memastikan uang dan stok cocok tanpa harus hadir terus di toko.
- **Kasir** — akunnya dibuat/diundang oleh pemilik, login dengan akunnya
  sendiri. Hanya mengakses layar kasir, shift miliknya, dan riwayat transaksi
  miliknya. Pekerjaannya: melayani antrean secepat mungkin, termasuk saat
  internet putus.

Konteks UMKM Indonesia yang mengikat desain: perangkat murah, koneksi tidak
stabil, pembayaran QRIS manual (tunjukkan QR toko, kasir menandai lunas),
pengguna tidak teknis, target sentuh besar, bahasa antarmuka Indonesia.

### Matriks izin peran

Batas izin ditegakkan di server dari sesi login, bukan dari data yang dikirim
klien. `store_id` selalu diambil dari sesi, tidak pernah dari body request.

| Kemampuan | Pemilik | Kasir |
|---|:---:|:---:|
| Daftar, buat toko, ubah pengaturan toko | ✓ | — |
| Buat, nonaktifkan, reset password akun kasir | ✓ | — |
| Kelola kategori, produk, harga | ✓ | — |
| Stok masuk dan penyesuaian stok | ✓ | — |
| Lihat produk dan stok (untuk jualan) | ✓ | ✓ |
| Buka/tutup shift milik sendiri, kas masuk/keluar | ✓ | ✓ |
| Buat transaksi, terima pembayaran, jual kasbon | ✓ | ✓ |
| Diskon di atas batas yang ditetapkan pemilik | ✓ (menyetujui) | mengajukan saja |
| Void transaksi | ✓ (menyetujui/melakukan) | mengajukan saja |
| Kelola pelanggan, terima pembayaran kasbon | ✓ | ✓ (terima pembayaran) |
| Laporan omzet, produk terlaris, per kasir | ✓ | — |
| Riwayat transaksi | semua | milik sendiri saja |
| Audit log | ✓ | — |

## 4. User story

Setiap story cukup kecil untuk selesai dalam satu sesi fokus dan diuji mandiri.
Story UI wajib verifikasi visual di browser; story kode wajib typecheck, lint,
dan test relevan hijau.

### US-001: Daftar dan buat toko
**Deskripsi:** Sebagai pemilik, saya ingin mendaftar dengan email dan password lalu membuat toko, supaya saya punya ruang kerja yang terisolasi dari toko lain.
**Ketergantungan:** tidak ada.

**Acceptance Criteria:**
- [ ] Daftar dengan email belum terpakai membuat akun pemilik + toko, lalu masuk ke dashboard kosong dengan panduan langkah berikutnya
- [ ] Email sudah terpakai atau password terlalu lemah ditolak dengan pesan yang menyebut penyebabnya, tanpa membuat akun setengah jadi
- [ ] Data toko baru tidak bisa diakses akun toko lain (test isolasi tenant)
- [ ] Typecheck, lint, dan test relevan hijau
- [ ] Verifikasi visual di browser (form daftar, keadaan kosong dashboard)

### US-002: Login akun
**Deskripsi:** Sebagai pemilik atau kasir, saya ingin login dengan email/username dan password akun saya sendiri, supaya setiap transaksi tercatat atas nama saya. Tidak ada PIN.
**Ketergantungan:** US-001.

**Acceptance Criteria:**
- [ ] Login benar membuat sesi cookie `httpOnly` dan mengantar pengguna ke halaman sesuai perannya
- [ ] Password salah menampilkan pesan umum "email/username atau password salah" tanpa membocorkan mana yang salah
- [ ] Percobaan login gagal berulang kena rate limit dan terkunci sementara, dengan sisa waktu tampil
- [ ] Akun yang dinonaktifkan pemilik tidak bisa login walau password benar
- [ ] Logout menghapus sesi; halaman terproteksi mengalihkan ke login
- [ ] Typecheck, lint, dan test relevan hijau
- [ ] Verifikasi visual di browser

### US-003: Kelola akun kasir
**Deskripsi:** Sebagai pemilik, saya ingin membuat, menonaktifkan, dan mereset password akun kasir, supaya hanya orang yang saya percaya yang bisa berjualan atas nama toko.
**Ketergantungan:** US-002.

**Acceptance Criteria:**
- [ ] Pemilik membuat akun kasir (nama, username/email, password awal); kasir bisa langsung login dengan akun itu
- [ ] Menonaktifkan akun kasir langsung memutus sesi aktifnya dan menolak login berikutnya
- [ ] Kasir tidak bisa membuka menu pengguna, laporan, atau pengaturan toko (ditolak di server, bukan hanya disembunyikan di UI)
- [ ] Typecheck, lint, dan test relevan hijau
- [ ] Verifikasi visual di browser

### US-004: Kelola kategori dan produk
**Deskripsi:** Sebagai pemilik, saya ingin mengelola kategori dan produk (nama, harga jual, harga modal, barcode, foto), supaya katalog kasir selalu mutakhir.
**Ketergantungan:** US-002.

**Acceptance Criteria:**
- [ ] Tambah/ubah/hapus-lembut produk; produk terhapus tidak muncul di kasir tetapi riwayat transaksinya tetap utuh
- [ ] Pencarian produk menemukan hasil walau ada salah ketik ringan, dan menyaring per kategori
- [ ] Foto produk terunggah ke R2 terkompresi; gagal unggah tidak menggagalkan penyimpanan produk
- [ ] Harga negatif atau nama kosong ditolak dengan pesan per kolom
- [ ] Typecheck, lint, dan test relevan hijau
- [ ] Verifikasi visual di browser (daftar produk, dialog tambah/ubah, keadaan kosong)

### US-005: Stok masuk dan penyesuaian
**Deskripsi:** Sebagai pemilik, saya ingin mencatat stok masuk dari pembelian dan penyesuaian stok dengan alasan wajib, supaya selisih stok selalu bisa ditelusuri.
**Ketergantungan:** US-004.

**Acceptance Criteria:**
- [ ] Stok masuk menambah stok dan mencatat harga modal terakhir sebagai acuan laba
- [ ] Penyesuaian tanpa alasan ditolak; penyesuaian tercatat di riwayat mutasi stok dengan nama pengubahnya
- [ ] Produk dengan stok di bawah ambang tampil dengan badge "stok menipis" dan bisa disaring
- [ ] Mutasi stok tidak bisa diubah/dihapus setelah tercatat; koreksi lewat mutasi baru
- [ ] Typecheck, lint, dan test relevan hijau
- [ ] Verifikasi visual di browser

### US-006: Seed katalog contoh
**Deskripsi:** Sebagai pemilik toko baru, saya ingin mengisi katalog contoh (kelontong/kedai/bangunan) sekali klik, supaya bisa langsung mencoba kasir tanpa mengetik ratusan produk.
**Ketergantungan:** US-004.

**Acceptance Criteria:**
- [ ] Seed hanya tersedia untuk toko yang katalognya masih kosong
- [ ] Setelah seed, produk contoh muncul di kasir dan bisa diubah/dihapus seperti produk biasa
- [ ] Typecheck, lint, dan test relevan hijau
- [ ] Verifikasi visual di browser

### US-007: Buka shift
**Deskripsi:** Sebagai kasir, saya ingin membuka shift dengan modal awal kas, supaya uang di laci bisa dipertanggungjawabkan di akhir shift.
**Ketergantungan:** US-002.

**Acceptance Criteria:**
- [ ] Satu akun kasir hanya punya satu shift terbuka; membuka shift kedua ditolak dengan penjelasan
- [ ] Transaksi tidak bisa dibuat sebelum shift terbuka; aplikasi mengantar kasir membuka shift dulu
- [ ] Modal awal tercatat dan menjadi dasar hitungan kas yang diharapkan saat tutup shift
- [ ] Typecheck, lint, dan test relevan hijau
- [ ] Verifikasi visual di browser

### US-008: Cari produk dan susun keranjang
**Deskripsi:** Sebagai kasir, saya ingin mencari produk dan menyusun keranjang dengan cepat, supaya antrean tidak menumpuk.
**Ketergantungan:** US-004, US-007.

**Acceptance Criteria:**
- [ ] Ketuk produk menambahkannya ke keranjang; jumlah bisa diubah/dihapus; total terhitung ulang seketika
- [ ] Pencarian dan chip kategori menyaring grid tanpa memuat ulang halaman
- [ ] Produk stok habis tampil jelas dan tidak bisa ditambah melebihi stok yang tersedia
- [ ] Keranjang tersimpan lokal; halaman dimuat ulang tidak menghilangkan keranjang
- [ ] Typecheck, lint, dan test relevan hijau
- [ ] Verifikasi visual di browser

### US-009: Bayar tunai
**Deskripsi:** Sebagai kasir, saya ingin menyelesaikan penjualan tunai dari keranjang dalam satu layar, supaya kembalian tidak salah hitung.
**Ketergantungan:** US-008.

**Acceptance Criteria:**
- [ ] Uang diterima ≥ total menutup transaksi, mengurangi stok tepat sekali, mencatat kas shift, dan menampilkan kembalian
- [ ] Uang diterima < total menampilkan kekurangan dan transaksi tidak tertutup
- [ ] Server menghitung ulang total dari harga produk; total kiriman klien yang tidak cocok ditolak
- [ ] Menekan Bayar dua kali tidak membuat dua transaksi (idempoten via `client_txn_id`)
- [ ] Typecheck, lint, dan test relevan hijau
- [ ] Verifikasi visual di browser

### US-010: Bayar QRIS manual, transfer, dan split
**Deskripsi:** Sebagai kasir, saya ingin menerima pembayaran QRIS manual, transfer, atau campuran beberapa metode, supaya pelanggan bisa membayar dengan cara apa pun.
**Ketergantungan:** US-009.

**Acceptance Criteria:**
- [ ] QRIS manual menampilkan QR toko; kasir menandai lunas setelah melihat bukti di aplikasi pelanggan
- [ ] Split payment: jumlah semua metode harus sama dengan total; kurang/lebih ditolak dengan selisih tampil
- [ ] Metode pembayaran tercatat per transaksi dan muncul terpisah di laporan metode bayar
- [ ] Typecheck, lint, dan test relevan hijau
- [ ] Verifikasi visual di browser

### US-011: Diskon dengan persetujuan pemilik
**Deskripsi:** Sebagai kasir, saya ingin memberi diskon dalam batas izin saya dan mengajukan persetujuan pemilik untuk diskon lebih besar, supaya harga tidak dimainkan tanpa sepengetahuan pemilik.
**Ketergantungan:** US-008.

**Acceptance Criteria:**
- [ ] Diskon di dalam batas yang ditetapkan pemilik langsung berlaku dan tercatat di transaksi
- [ ] Diskon di atas batas membutuhkan persetujuan akun pemilik yang login; tanpa persetujuan transaksi tidak bisa ditutup dengan diskon itu
- [ ] Besaran diskon, pemberi, dan penyetuju tercatat dan tampil di riwayat transaksi
- [ ] Typecheck, lint, dan test relevan hijau
- [ ] Verifikasi visual di browser

### US-012: Jual kasbon
**Deskripsi:** Sebagai kasir, saya ingin menjual secara kasbon kepada pelanggan terdaftar, supaya pelanggan tetap bisa belanja dan utangnya tercatat rapi.
**Ketergantungan:** US-009, US-014 (pelanggan terdaftar).

**Acceptance Criteria:**
- [ ] Kasbon hanya untuk pelanggan terdaftar; tanpa pelanggan terpilih opsi kasbon tidak bisa dipakai
- [ ] Transaksi kasbon mengurangi stok, tidak menambah kas shift, dan menambah saldo kasbon pelanggan
- [ ] Saldo kasbon pelanggan tampil sebelum kasbon baru ditambahkan
- [ ] Typecheck, lint, dan test relevan hijau
- [ ] Verifikasi visual di browser

### US-013: Tutup shift dan hitung pecahan
**Deskripsi:** Sebagai kasir, saya ingin menutup shift dengan menghitung pecahan uang fisik, supaya selisih kas ketahuan dan tercatat.
**Ketergantungan:** US-007, US-009.

**Acceptance Criteria:**
- [ ] Layar tutup shift menampilkan kas yang diharapkan (modal + tunai masuk − kas keluar) dan kolom hitung pecahan
- [ ] Selisih antara hitungan fisik dan kas yang diharapkan tampil dan tersimpan; shift tertutup tidak bisa dibuka lagi
- [ ] Kas masuk/keluar di tengah shift wajib keterangan dan ikut hitungan kas yang diharapkan
- [ ] Typecheck, lint, dan test relevan hijau
- [ ] Verifikasi visual di browser

### US-014: Pelanggan dan pembayaran kasbon
**Deskripsi:** Sebagai pemilik atau kasir, saya ingin mengelola pelanggan dan menerima pembayaran kasbon sebagian, supaya utang pelanggan tidak tercecer.
**Ketergantungan:** US-002.

**Acceptance Criteria:**
- [ ] Tambah/ubah pelanggan (nama, nomor WhatsApp opsional); riwayat kasbon per pelanggan tampil urut waktu
- [ ] Pembayaran kasbon sebagian mengurangi saldo; pembayaran melebihi saldo ditolak
- [ ] Tombol pengingat membuka WhatsApp dengan pesan tagihan yang sudah terisi (nama, saldo, nama toko)
- [ ] Typecheck, lint, dan test relevan hijau
- [ ] Verifikasi visual di browser

### US-015: Laporan pemilik
**Deskripsi:** Sebagai pemilik, saya ingin melihat omzet, metode bayar, produk terlaris, dan kinerja per kasir, supaya keputusan toko berdasarkan data.
**Ketergantungan:** US-009.

**Acceptance Criteria:**
- [ ] Dashboard menampilkan omzet hari ini, grafik 7 hari, dan peringatan stok menipis; hari tanpa transaksi tampil nol, bukan error
- [ ] Laporan bisa disaring rentang tanggal (zona waktu Asia/Jakarta) dan angkanya cocok dengan riwayat transaksi pada rentang yang sama
- [ ] Kasir tidak bisa mengakses laporan (ditolak di server)
- [ ] Typecheck, lint, dan test relevan hijau
- [ ] Verifikasi visual di browser

### US-016: Riwayat, cetak ulang, dan void
**Deskripsi:** Sebagai pemilik, saya ingin melihat riwayat transaksi, mencetak ulang struk, dan membatalkan (void) transaksi yang salah, supaya kesalahan bisa dikoreksi tanpa mengacaukan stok dan kas.
**Ketergantungan:** US-009.

**Acceptance Criteria:**
- [ ] Riwayat menampilkan transaksi dengan penyaring tanggal/kasir/metode; detail menampilkan item, diskon, dan pembayaran
- [ ] Cetak ulang menghasilkan struk yang sama dengan penanda "cetak ulang"
- [ ] Void oleh pemilik (atau persetujuan pemilik untuk pengajuan kasir) mengembalikan stok, membalik kasbon, dan menyesuaikan kas shift yang masih terbuka; void tercatat di audit log dengan alasan
- [ ] Transaksi yang sudah di-void tidak bisa di-void lagi dan tidak dihitung di laporan omzet
- [ ] Typecheck, lint, dan test relevan hijau
- [ ] Verifikasi visual di browser

### US-017: Tetap jualan saat offline
**Deskripsi:** Sebagai kasir, saya ingin tetap bisa berjualan saat internet putus, supaya toko tidak berhenti hanya karena koneksi.
**Ketergantungan:** US-008, US-009.

**Acceptance Criteria:**
- [ ] Katalog dan pelanggan tersimpan lokal (PWA + Dexie); layar kasir tetap terbuka dan bisa dipakai tanpa jaringan
- [ ] Transaksi offline tersimpan di antrean lokal dengan nomor nota perangkat dan indikator "belum terkirim" yang terlihat
- [ ] Menutup dan membuka kembali aplikasi tidak menghilangkan antrean offline
- [ ] Typecheck, lint, dan test relevan hijau
- [ ] Verifikasi visual di browser dengan jaringan dimatikan (mode offline DevTools)

### US-018: Sinkronisasi idempoten
**Deskripsi:** Sebagai kasir, saya ingin antrean transaksi offline terkirim otomatis saat online tanpa dobel, supaya stok dan omzet tetap benar.
**Ketergantungan:** US-017.

**Acceptance Criteria:**
- [ ] Saat koneksi kembali, antrean terkirim otomatis; indikator "belum terkirim" berkurang sampai nol
- [ ] Transaksi yang sama terkirim dua kali hanya tercatat sekali di server (`client_txn_id` UUID v7 unik per transaksi)
- [ ] Stok berkurang tepat sekali per transaksi walau sinkronisasi diulang; konflik stok (stok server tidak cukup) ditandai untuk ditinjau pemilik, bukan hilang diam-diam
- [ ] Uji beban: 200 transaksi antrean termasuk 20 duplikat menghasilkan tepat 180 transaksi tercatat
- [ ] Typecheck, lint, dan test relevan hijau
- [ ] Verifikasi visual di browser

### US-019: Struk 58mm dan WhatsApp
**Deskripsi:** Sebagai kasir, saya ingin mencetak struk 58mm atau mengirimnya via WhatsApp, supaya pelanggan mendapat bukti belanja.
**Ketergantungan:** US-009.

**Acceptance Criteria:**
- [ ] Struk 58mm tampil rapi (nama toko, item, total, kembalian, nomor nota) untuk cetak browser dan printer thermal ESC/POS via Web Bluetooth
- [ ] Kirim WhatsApp membuka percakapan dengan ringkasan struk terisi; tanpa nomor pelanggan, kasir bisa mengetik nomor manual
- [ ] Printer Bluetooth yang pernah dipasangkan menjadi printer favorit dan tersambung kembali tanpa memilih ulang
- [ ] Typecheck, lint, dan test relevan hijau
- [ ] Verifikasi visual di browser; cetak Bluetooth diverifikasi manual di Android (tidak bisa diuji di sandbox)

### US-020: Scan barcode kamera
**Deskripsi:** Sebagai kasir, saya ingin memindai barcode produk dengan kamera, supaya produk masuk keranjang tanpa mengetik.
**Ketergantungan:** US-008.

**Acceptance Criteria:**
- [ ] Barcode yang dikenal langsung menambah produk ke keranjang; barcode tak dikenal menampilkan pesan dan menawarkan pencarian manual
- [ ] Izin kamera diminta saat fitur pertama dipakai, dengan penjelasan manfaat; penolakan izin tidak mengunci layar kasir
- [ ] Typecheck, lint, dan test relevan hijau
- [ ] Verifikasi visual di browser; pemindaian nyata diverifikasi manual di Android

## 5. Functional requirements

- FR-1: Sistem harus mengizinkan pemilik mendaftar dengan email + password dan membuat toko yang terisolasi; email duplikat ditolak.
- FR-2: Sistem harus mengautentikasi semua pengguna (pemilik dan kasir) dengan login email/username + password. Tidak ada PIN dan tidak ada registrasi perangkat sebagai syarat masuk.
- FR-3: Saat login gagal berulang melewati batas, sistem harus mengunci sementara akun/alamat tersebut dan menampilkan sisa waktu kunci.
- FR-4: Sistem harus menyimpan sesi dalam cookie `httpOnly`; logout dan penonaktifan akun harus memutus sesi yang berlaku.
- FR-5: Pemilik harus bisa membuat, menonaktifkan, dan mereset password akun kasir; kasir tidak boleh mengakses fungsi pemilik, ditegakkan di server.
- FR-6: Sistem harus mengambil `store_id` dan peran dari sesi login untuk setiap request; nilai dari klien tidak boleh dipercaya.
- FR-7: Pemilik harus bisa mengelola kategori dan produk (nama, harga jual, harga modal, barcode, foto di R2) dengan hapus-lembut.
- FR-8: Sistem harus menyediakan pencarian produk toleran salah ketik ringan, saring kategori, saring stok menipis, dan paginasi.
- FR-9: Sistem harus mencatat setiap mutasi stok (pembelian, penjualan, penyesuaian, void) sebagai baris riwayat yang tidak bisa diubah; penyesuaian wajib alasan.
- FR-10: Sistem harus menandai produk di bawah ambang stok menipis dan menampilkannya di dashboard pemilik.
- FR-11: Sistem harus menawarkan seed katalog contoh hanya untuk toko berkatalog kosong.
- FR-12: Kasir harus membuka shift dengan modal awal sebelum bisa bertransaksi; satu akun hanya boleh punya satu shift terbuka.
- FR-13: Sistem harus mencatat kas masuk/keluar di tengah shift dengan keterangan wajib.
- FR-14: Saat menutup shift, sistem harus menghitung kas yang diharapkan, menerima hitungan pecahan fisik, dan menyimpan selisihnya.
- FR-15: Layar kasir harus menyediakan grid produk, pencarian, chip kategori, dan keranjang yang tersimpan lokal melewati muat ulang halaman.
- FR-16: Sistem harus mencegah penjualan melebihi stok yang tersedia pada saat transaksi dibuat.
- FR-17: Server harus menghitung ulang total transaksi dari harga produk tersimpan dan menolak transaksi bila total klien tidak cocok.
- FR-18: Pembayaran tunai harus menghitung kembalian dan menolak uang diterima di bawah total.
- FR-19: Sistem harus mendukung QRIS manual, transfer, dan split payment; jumlah pembayaran harus sama dengan total.
- FR-20: Diskon di dalam batas izin kasir berlaku langsung; diskon di atas batas harus disetujui akun pemilik yang login sebelum transaksi ditutup.
- FR-21: Penjualan kasbon harus mensyaratkan pelanggan terdaftar, mengurangi stok, tidak menambah kas shift, dan menambah saldo kasbon pelanggan.
- FR-22: Sistem harus mengelola pelanggan dan riwayat kasbonnya; pembayaran kasbon sebagian diperbolehkan, pembayaran melebihi saldo ditolak.
- FR-23: Sistem harus menyediakan pengingat kasbon via tautan WhatsApp dengan pesan terisi otomatis.
- FR-24: Dashboard dan laporan pemilik harus menampilkan omzet hari ini, grafik 7 hari, metode bayar, produk terlaris, per kasir, dan peringatan stok, dengan batas hari Asia/Jakarta.
- FR-25: Sistem harus menyediakan riwayat dan detail transaksi; kasir hanya melihat transaksinya sendiri.
- FR-26: Void harus mengembalikan stok, membalik kasbon, menyesuaikan kas shift terbuka, dan tercatat di audit log dengan alasan serta penyetuju.
- FR-27: Aplikasi harus bisa dipasang sebagai PWA dan membuka layar kasir dari cache tanpa jaringan.
- FR-28: Katalog produk dan pelanggan harus tersimpan lokal (Dexie) dan diperbarui lewat sinkronisasi delta dari server.
- FR-29: Transaksi offline harus masuk antrean lokal bernomor nota perangkat dengan indikator "belum terkirim" yang terlihat kasir.
- FR-30: Saat online kembali, sistem harus mengirim antrean otomatis; server harus menolak duplikat berdasarkan `client_txn_id` tanpa mengurangi stok dua kali.
- FR-31: Konflik sinkronisasi (mis. stok server tidak cukup) harus ditandai untuk ditinjau pemilik; data tidak boleh hilang diam-diam. Aturan menang: data server menang untuk katalog, transaksi antrean tetap dicatat apa adanya.
- FR-32: Sistem harus menghasilkan struk 58mm untuk cetak browser dan ESC/POS Web Bluetooth, serta ringkasan struk untuk WhatsApp.
- FR-33: Sistem harus mendukung pemindaian barcode kamera (`BarcodeDetector`) dengan jalan keluar pencarian manual bila tidak tersedia/ditolak.
- FR-34: Setiap kejadian penting (login gagal, diskon disetujui, void, penyesuaian stok, perubahan akun) harus tercatat di audit log tanpa memuat password/token.
- FR-35: Semua nominal uang harus bilangan bulat rupiah; tidak ada pecahan sen dan tidak ada float untuk uang.
- FR-36: Keadaan kosong, gagal, dan offline harus punya tampilan dan pesan berbahasa Indonesia yang menyebut langkah berikutnya, bukan halaman error mentah.

### Flowchart alur transaksi kasir (termasuk offline)

Satu alur kunci dari login sampai struk, termasuk cabang gagal dan offline.
Bentuk: stadium = mulai/selesai (terminator), kotak = proses, belah ketupat =
keputusan.

```mermaid
flowchart TD
    mulai(["Mulai: kasir membuka aplikasi"]) --> login["Login email/username + password"]
    login --> cekLogin{"Login berhasil?"}
    cekLogin -- "Tidak" --> gagalLogin["Tampilkan pesan salah, hitung percobaan gagal"]
    gagalLogin --> login
    cekLogin -- "Ya" --> cekShift{"Shift sudah terbuka?"}
    cekShift -- "Belum" --> bukaShift["Buka shift dengan modal awal"]
    bukaShift --> keranjang["Susun keranjang: cari, ketuk, atau scan produk"]
    cekShift -- "Sudah" --> keranjang
    keranjang --> cekStok{"Stok cukup untuk semua item?"}
    cekStok -- "Tidak" --> perbaiki["Tandai item bermasalah, kasir memperbaiki keranjang"]
    perbaiki --> keranjang
    cekStok -- "Ya" --> diskon{"Diskon di atas batas izin kasir?"}
    diskon -- "Ya" --> setuju{"Pemilik menyetujui?"}
    setuju -- "Tidak" --> keranjang
    setuju -- "Ya" --> bayar["Pilih bayar: tunai, QRIS, transfer, split, kasbon"]
    diskon -- "Tidak" --> bayar
    bayar --> cekBayar{"Pembayaran sah dan cukup?"}
    cekBayar -- "Tidak" --> bayar
    cekBayar -- "Ya" --> cekOnline{"Ada koneksi internet?"}
    cekOnline -- "Ya" --> kirim["Kirim transaksi ke server, stok berkurang atomik"]
    cekOnline -- "Tidak" --> antre["Simpan antrean lokal, tandai belum terkirim"]
    antre --> struk["Tampilkan struk, cetak atau kirim WhatsApp"]
    kirim --> struk
    struk --> selesai(["Selesai: siap transaksi berikutnya"])
```

Gambar: [flowchart-transaksi-kasir.svg](diagrams/flowchart-transaksi-kasir.svg)

### Flowchart stok masuk dan penyesuaian

```mermaid
flowchart TD
    mulai(["Mulai: pemilik membuka menu stok"]) --> pilih{"Jenis mutasi?"}
    pilih -- "Stok masuk" --> masuk["Isi jumlah dan harga modal pembelian"]
    masuk --> simpanMasuk["Simpan mutasi pembelian, stok bertambah"]
    pilih -- "Penyesuaian" --> sesuaikan["Isi jumlah koreksi dan alasan wajib"]
    sesuaikan --> cekAlasan{"Alasan terisi?"}
    cekAlasan -- "Tidak" --> tolak["Tolak simpan, minta alasan"]
    tolak --> sesuaikan
    cekAlasan -- "Ya" --> simpanSesuai["Simpan mutasi penyesuaian atas nama pemilik"]
    simpanMasuk --> cekMenipis{"Stok di bawah ambang menipis?"}
    simpanSesuai --> cekMenipis
    cekMenipis -- "Ya" --> tandai["Tandai stok menipis di katalog dan dashboard"]
    cekMenipis -- "Tidak" --> selesai(["Selesai"])
    tandai --> selesai
```

Gambar: [flowchart-stok.svg](diagrams/flowchart-stok.svg)

### Flowchart persetujuan diskon dan void

```mermaid
flowchart TD
    mulai(["Mulai: kasir mengajukan diskon besar atau void"]) --> catat["Catat pengajuan beserta alasan"]
    catat --> pemilik{"Pemilik login dan meninjau?"}
    pemilik -- "Belum" --> tunggu["Pengajuan menunggu, transaksi belum berubah"]
    tunggu --> pemilik
    pemilik -- "Sudah" --> keputusan{"Disetujui pemilik?"}
    keputusan -- "Tidak" --> ditolak["Pengajuan ditolak, kasir diberi tahu"]
    keputusan -- "Ya" --> terapkan["Terapkan: diskon berlaku atau void membalik stok, kasbon, dan kas"]
    terapkan --> audit["Tulis audit log: pengaju, penyetuju, alasan"]
    ditolak --> audit
    audit --> selesai(["Selesai"])
```

Gambar: [flowchart-persetujuan.svg](diagrams/flowchart-persetujuan.svg)

## 6. Non-goals

Yang sengaja tidak dikerjakan di versi ini, beserta alasannya:

- **Pembayaran QRIS otomatis / payment gateway** (Midtrans dan sejenisnya) —
  butuh pendaftaran merchant dan webhook; QRIS manual cukup untuk MVP. Ditinjau
  ulang setelah pilot (lihat Q-2).
- **Multi-cabang dan transfer stok antar cabang** — menambah kerumitan isolasi
  dan stok sebelum satu toko terbukti jalan.
- **Aplikasi native Android/iOS** — PWA menutup kebutuhan pasang di HP tanpa
  proses rilis store.
- **Marketplace, toko online, dan integrasi e-commerce** — di luar pekerjaan
  kasir di toko fisik.
- **Akuntansi lengkap** (jurnal, neraca, pajak) — laporan MVP hanya operasional
  toko; ekspor untuk pembukuan menyusul bila diminta.
- **PIN kasir dan registrasi perangkat** — keputusan refi: semua pengguna login
  akun (lihat catatan keputusan D-2).

## 7. Design considerations

- **Bahasa dan istilah:** seluruh antarmuka Bahasa Indonesia dengan istilah yang
  sama seperti glosarium (kasbon, shift, struk, stok menipis).
- **Target sentuh besar** dan kontras cukup untuk HP murah di bawah cahaya toko;
  layar kasir bisa dipakai satu tangan untuk transaksi umum.
- **Keadaan yang wajib dirancang:** kosong (belum ada produk/pelanggan/transaksi),
  memuat, gagal jaringan, offline dengan antrean belum terkirim, dan stok habis.
  Keadaan kosong selalu menawarkan langkah berikutnya (mis. "Tambah produk" atau
  "Isi katalog contoh").
- **Komponen dipakai ulang:** tombol, input, dialog, lembar bawah (sheet),
  toast, pad angka untuk uang, dan penampil nominal rupiah yang konsisten.
- **Aksesibilitas:** label formulir terhubung ke input, fokus keyboard terlihat,
  status tidak disampaikan hanya lewat warna (badge stok menipis memakai teks).
- **Tema terang/gelap** mengikuti pengaturan perangkat, dengan token warna yang
  sama di kedua tema.

Wireframe teks layar kasir (mockup visual belum ada):

```text
┌──────────────────────────────────────────────┐
│ Nama toko · Kasir: Budi · Shift terbuka      │
│ [Cari produk...] [Scan]   ● Online / Offline │
│ Chip: Semua | Makanan | Minuman | ...        │
├──────────────────────────────┬───────────────┤
│ Grid produk (foto, nama,     │ Keranjang     │
│ harga, badge stok)           │ item, jumlah, │
│                              │ diskon, total │
│                              │ [ Bayar ]     │
└──────────────────────────────┴───────────────┘
Keadaan kosong grid: "Belum ada produk" + tombol Tambah/Seed.
Offline: spanduk "Offline — N transaksi belum terkirim".
```

## 8. Technical considerations

**Stack terkunci dan alasannya**

- **React + Next.js (App Router), TypeScript strict, Tailwind CSS** — satu
  codebase untuk UI dan API route; keputusan refi.
- **Cloudflare Workers** sebagai runtime — dekat dengan pengguna Indonesia,
  biaya jalan rendah, tanpa server yang dirawat sendiri.
- **Adapter Next.js di Cloudflare: perlu diverifikasi.** Dokumentasi Cloudflare
  kini mengarahkan proyek Next.js baru ke **vinext** dan menyebut **OpenNext**
  untuk pemeliharaan proyek yang sudah berjalan. Karena arah ini bisa berubah,
  Fase 1 diawali **spike kecil** (maksimal satu sesi): buat halaman contoh +
  satu API route + baca/tulis D1, deploy ke Workers, ukur apakah build, routing,
  dan binding berjalan. Hasil spike menentukan adapter yang dikunci dan dicatat
  sebagai keputusan baru; PRD ini tidak mengunci adapter sebelum spike.
- **Cloudflare D1 (SQLite) + Drizzle ORM** — database serverless yang menyatu
  dengan Workers. Konsekuensi yang mengikat desain: transaksi multi-tabel
  memakai `batch()`, tidak ada koneksi database persisten, dan pencarian produk
  memakai FTS5/trigram lokal. Skema dirancang ulang untuk D1, bukan dipindah
  mentah dari proyek PostgreSQL sebelumnya.
- **Cloudflare R2** untuk foto produk; **Turnstile** untuk form publik
  (daftar/login) bila spam terbukti jadi masalah.
- **PWA + Dexie (IndexedDB)** untuk katalog lokal dan antrean transaksi offline.
- **Pengujian:** Vitest untuk unit/integrasi API terhadap D1 lokal (Wrangler),
  Playwright untuk alur kasir ujung-ke-ujung, CI GitHub Actions
  (lint, typecheck, test, build).

**Kebutuhan non-fungsional**

| Aspek | Batas yang mengikat |
|---|---|
| Performa kasir | Grid produk tampil dari cache lokal < 1 detik di HP Android kelas bawah; transaksi tunai median < 30 detik (metrik Bagian 2) |
| Offline | Layar kasir, katalog, dan antrean transaksi berfungsi penuh tanpa jaringan; sinkronisasi otomatis saat online |
| Keamanan sesi | Cookie `httpOnly`, `Secure`, `SameSite=Lax`; password di-hash dengan algoritma lambat yang tersedia di Workers (mis. PBKDF2 via Web Crypto, parameter dicatat saat implementasi) |
| Uang | Bilangan bulat rupiah di semua lapisan (FR-35) |
| Waktu | Batas hari laporan Asia/Jakarta; cap waktu disimpan UTC |
| Aksesibilitas | Lihat Bagian 7; target sentuh ≥ 44px |

### Diagram arsitektur

```mermaid
flowchart LR
    subgraph perangkat["Perangkat kasir dan pemilik"]
        pwa["PWA Next.js di browser"]
        dexie["Dexie: katalog lokal dan antrean offline"]
        printer["Printer thermal Bluetooth"]
        kamera["Kamera pemindai barcode"]
    end
    subgraph cloudflare["Cloudflare"]
        worker["Workers: aplikasi Next.js dan API"]
        d1["D1: data toko, transaksi, stok, kasbon"]
        r2["R2: foto produk"]
    end
    wa["WhatsApp: struk dan pengingat kasbon"]
    pwa --> dexie
    pwa --> printer
    pwa --> kamera
    pwa -- "HTTPS, sesi cookie" --> worker
    worker --> d1
    worker --> r2
    pwa -- "tautan wa.me terisi" --> wa
```

Gambar: [arsitektur-sistem.svg](diagrams/arsitektur-sistem.svg)

### Sequence login akun

```mermaid
sequenceDiagram
    actor P as Pengguna
    participant W as PWA Next.js
    participant A as API di Workers
    participant D as D1
    P->>W: Isi email/username dan password
    W->>A: POST /api/auth/login
    A->>D: Cari akun, periksa hash password dan status aktif
    alt Password benar dan akun aktif
        A->>D: Buat sesi, catat login berhasil
        A-->>W: Cookie sesi httpOnly
        W-->>P: Masuk ke halaman sesuai peran
    else Password salah atau akun nonaktif
        A->>D: Catat login gagal untuk rate limit
        A-->>W: Pesan umum, tanpa membocorkan penyebab
        W-->>P: Tampilkan pesan dan sisa percobaan
    end
```

Gambar: [sequence-login.svg](diagrams/sequence-login.svg)

### Sequence sinkronisasi offline

```mermaid
sequenceDiagram
    actor K as Kasir
    participant W as PWA dan antrean Dexie
    participant A as API di Workers
    participant D as D1
    K->>W: Selesaikan transaksi saat offline
    W->>W: Simpan antrean dengan client_txn_id UUID v7
    W-->>K: Struk tampil, tanda belum terkirim
    Note over W,A: Koneksi internet kembali
    W->>A: POST /api/sales/batch berisi antrean
    A->>D: Periksa client_txn_id yang sudah tercatat
    alt Transaksi baru
        A->>D: Catat transaksi, kurangi stok atomik, catat kas dan kasbon
        A-->>W: Diterima dengan nomor struk server
    else Duplikat terkirim ulang
        A-->>W: Sudah tercatat, tidak dicatat lagi
    else Stok server tidak cukup
        A-->>W: Ditandai konflik untuk ditinjau pemilik
    end
    W->>W: Hapus dari antrean atau tandai konflik
    W-->>K: Indikator belum terkirim berkurang
```

Gambar: [sequence-sinkronisasi-offline.svg](diagrams/sequence-sinkronisasi-offline.svg)

### ERD data inti

```mermaid
erDiagram
    stores ||--o{ users : "punya akun"
    stores ||--o{ categories : punya
    stores ||--o{ products : punya
    categories ||--o{ products : mengelompokkan
    stores ||--o{ customers : punya
    users ||--o{ shifts : membuka
    shifts ||--o{ cash_movements : mencatat
    shifts ||--o{ sales : menampung
    users ||--o{ sales : melayani
    customers ||--o{ sales : "membeli kasbon"
    sales ||--|{ sale_items : berisi
    products ||--o{ sale_items : terjual
    sales ||--|{ payments : dibayar
    customers ||--o{ kasbon_entries : "punya riwayat kasbon"
    products ||--o{ stock_movements : "punya mutasi stok"
    stores ||--o{ audit_logs : mencatat
    stores {
        text id PK
        text name
        text timezone
    }
    users {
        text id PK
        text store_id FK
        text email_or_username
        text password_hash
        text role
        boolean is_active
    }
    products {
        text id PK
        text store_id FK
        text category_id FK
        text name
        integer price_idr
        integer cost_idr
        integer stock
        text barcode
    }
    sales {
        text id PK
        text store_id FK
        text shift_id FK
        text cashier_id FK
        text customer_id FK
        text client_txn_id UK
        text receipt_no
        integer total_idr
        text status
    }
    kasbon_entries {
        text id PK
        text customer_id FK
        text sale_id FK
        integer amount_idr
        text kind
    }
```

Gambar: [erd-data-inti.svg](diagrams/erd-data-inti.svg)

### State diagram shift

```mermaid
stateDiagram-v2
    [*] --> BelumBuka: kasir login
    BelumBuka --> Terbuka: buka shift dengan modal awal
    Terbuka --> Terbuka: transaksi dan kas masuk/keluar
    Terbuka --> Tertutup: tutup shift, hitung pecahan, selisih dicatat
    Tertutup --> [*]: shift selesai, tidak bisa dibuka lagi
```

Gambar: [state-shift.svg](diagrams/state-shift.svg)

### State diagram transaksi dan kasbon

```mermaid
stateDiagram-v2
    [*] --> Keranjang: kasir menyusun item
    Keranjang --> MenungguPersetujuan: diskon di atas batas izin
    MenungguPersetujuan --> Keranjang: pemilik menolak
    MenungguPersetujuan --> Tertutup: pemilik menyetujui dan pembayaran sah
    Keranjang --> AntreOffline: pembayaran sah saat offline
    Keranjang --> Tertutup: pembayaran sah saat online
    AntreOffline --> Tertutup: sinkronisasi diterima server
    AntreOffline --> Konflik: stok server tidak cukup
    Konflik --> Tertutup: pemilik meninjau dan menerima
    Tertutup --> Void: void disetujui pemilik dengan alasan
    Tertutup --> [*]: selesai
    Void --> [*]: stok, kasbon, dan kas dibalik
```

Gambar: [state-transaksi.svg](diagrams/state-transaksi.svg)

### Kamus data (inti)

| Entitas | Field penting | Aturan bisnis |
|---|---|---|
| `stores` | `id`, `name`, `timezone` | Satu toko = satu tenant; semua data lain membawa `store_id` |
| `users` | `email_or_username`, `password_hash`, `role` (`owner`/`cashier`), `is_active` | Login akun untuk semua; tanpa PIN; nonaktif = tidak bisa login |
| `sessions` | `user_id`, `expires_at` | Cookie `httpOnly`; dicabut saat logout/penonaktifan |
| `products` | `name`, `price_idr`, `cost_idr`, `stock`, `barcode`, `photo_key` (R2), `deleted_at` | Uang bilangan bulat; hapus-lembut |
| `stock_movements` | `product_id`, `kind`, `qty_delta`, `reason`, `actor_id` | Tidak bisa diubah; penyesuaian wajib `reason` |
| `shifts` | `cashier_id`, `opening_cash_idr`, `expected_cash_idr`, `counted_cash_idr`, `variance_idr`, `status` | Satu shift terbuka per akun kasir |
| `sales` | `client_txn_id` unik, `receipt_no`, `total_idr`, `discount_idr`, `status` | Idempoten; total dihitung ulang server |
| `sale_items` | `product_id`, `qty`, `price_idr` saat transaksi | Harga dibekukan saat transaksi, tidak ikut perubahan harga katalog |
| `payments` | `method` (`cash`/`qris`/`transfer`/`kasbon`), `amount_idr` | Jumlah pembayaran = total transaksi |
| `customers` | `name`, `whatsapp` opsional | Kasbon hanya untuk pelanggan terdaftar |
| `kasbon_entries` | `kind` (`charge`/`payment`), `amount_idr`, `sale_id` | Saldo = jumlah charge − payment; tidak boleh negatif |
| `audit_logs` | `actor_id`, `action`, `detail` tanpa rahasia | Append-only |

### Kontrak API ringkas

| Endpoint | Metode | Peran | Respons gagal utama |
|---|---|---|---|
| `/api/auth/register` | POST | publik | 409 email terpakai, 422 password lemah |
| `/api/auth/login` | POST | publik | 401 kredensial salah, 429 rate limit |
| `/api/auth/logout` | POST | login | 401 belum login |
| `/api/users` | GET/POST/PATCH | pemilik | 403 bukan pemilik |
| `/api/categories`, `/api/products` | GET/POST/PATCH/DELETE | baca: login; tulis: pemilik | 403, 404, 422 data tidak valid |
| `/api/products/seed` | POST | pemilik | 409 katalog tidak kosong |
| `/api/stock/movements` | POST | pemilik | 422 penyesuaian tanpa alasan |
| `/api/shifts/open`, `/api/shifts/close`, `/api/shifts/current` | POST/GET | login | 409 shift sudah terbuka/belum terbuka |
| `/api/shifts/cash-movements` | POST | login | 422 tanpa keterangan |
| `/api/sales` | POST/GET | login | 409 stok tidak cukup, 422 total tidak cocok |
| `/api/sales/batch` | POST | login | per item: diterima/duplikat/konflik |
| `/api/sales/:id/void` | POST | pemilik (kasir mengajukan) | 409 sudah void |
| `/api/customers`, `/api/customers/:id/kasbon` | GET/POST | login | 422 pembayaran melebihi saldo |
| `/api/reports/*` | GET | pemilik | 403 bukan pemilik |
| `/api/sync?since=` | GET | login | 401 belum login |
| `/api/uploads` | POST | pemilik | 413 berkas terlalu besar, 415 tipe tidak didukung |

## 9. Prioritas dan rencana fase

**MoSCoW**

| Prioritas | Isi | Alasan |
|---|---|---|
| Must (MVP) | Login akun dan peran, produk dan stok, kasir dan shift, kasbon, laporan dasar, offline dan sinkronisasi idempoten | Tanpa ini produk tidak menyelesaikan masalah Bagian 1 |
| Should | Struk Bluetooth, scan barcode, seed katalog, pengingat WhatsApp | Mempercepat dan mempermudah, tetapi kasir tetap jalan tanpanya |
| Could | Ekspor laporan CSV, tema kustom toko, multi-harga (ecer/grosir) | Berguna setelah pilot membuktikan kebutuhan |
| Won't (versi ini) | Lihat non-goals Bagian 6 | Melindungi MVP dari pelebaran |

**Fase pengerjaan dan gerbangnya.** Setiap fase menghasilkan sesuatu yang bisa
didemokan dan diuji. Fase selesai berarti acceptance criteria story fase itu
terbukti, typecheck/lint/test hijau, dan laporan singkat ke refi. **Berhenti di
akhir setiap fase dan tunggu persetujuan refi; persetujuan satu fase bukan
persetujuan fase berikutnya.**

| Fase | Isi | Story | Bukti selesai |
|---|---|---|---|
| 1. Fondasi dan auth | Spike adapter vinext vs OpenNext, scaffold Next.js di Workers, skema D1 awal (stores/users/sessions/audit), daftar/login/logout, kelola akun kasir, isolasi tenant, CI | US-001, US-002, US-003 | Spike terdokumentasi dan adapter dikunci; test isolasi tenant dan rate limit hijau; demo login pemilik dan kasir |
| 2. Produk dan stok | Kategori, produk, foto R2, pencarian, mutasi stok, stok menipis, seed katalog | US-004, US-005, US-006 | Katalog 300 produk dicari cepat; mutasi stok tertelusur |
| 3. Kasir dan shift | Shift, keranjang, bayar tunai/QRIS/transfer/split, diskon berpersetujuan, struk dasar | US-007, US-008, US-009, US-010, US-011, US-013 | Transaksi ujung-ke-ujung; stok berkurang tepat sekali; selisih shift tercatat |
| 4. Kasbon dan laporan | Pelanggan, kasbon dan pembayarannya, dashboard, laporan, riwayat, void | US-012, US-014, US-015, US-016 | Angka laporan cocok riwayat; void membalik stok/kasbon/kas |
| 5. Offline dan perangkat | PWA, katalog lokal Dexie, antrean dan sinkronisasi idempoten, struk Bluetooth, scan barcode | US-017, US-018, US-019, US-020 | Uji 200 antrean + 20 duplikat = 180 tercatat; jualan offline penuh |
| 6. Pilot dan QA | Pilot toko nyata, pelatihan, perbaikan temuan, audit keamanan sebelum rilis | semua | Metrik Bagian 2 dievaluasi; temuan audit ditutup/diterima refi |

```mermaid
gantt
    title Rencana fase Kasir Pinter Banget (urutan dan gerbang, bukan janji tanggal)
    dateFormat YYYY-MM-DD
    axisFormat %d %b
    section Fondasi
    Fase 1 Fondasi dan auth           :f1, 2026-12-14, 7d
    Gerbang persetujuan refi          :milestone, g1, after f1, 0d
    section Katalog
    Fase 2 Produk dan stok            :f2, after g1, 7d
    Gerbang persetujuan refi          :milestone, g2, after f2, 0d
    section Jualan
    Fase 3 Kasir dan shift            :f3, after g2, 10d
    Gerbang persetujuan refi          :milestone, g3, after f3, 0d
    section Uang dan laporan
    Fase 4 Kasbon dan laporan         :f4, after g3, 7d
    Gerbang persetujuan refi          :milestone, g4, after f4, 0d
    section Offline
    Fase 5 Offline dan perangkat      :f5, after g4, 10d
    Gerbang persetujuan refi          :milestone, g5, after f5, 0d
    section Rilis
    Fase 6 Pilot dan QA               :f6, after g5, 14d
```

Gambar: [gantt-rencana-fase.svg](diagrams/gantt-rencana-fase.svg)

## 10. Rollout dan risiko peluncuran

- **Bertahap:** pertama dipakai sendiri/demonstrasi, lalu pilot terbatas
  (target 1–3 toko kenalan) di Fase 6, baru dibuka lebih luas setelah metrik
  pilot dievaluasi bersama refi.
- **Pemicu berhenti/rollback:** transaksi hilang atau dobel di pilot, selisih
  stok tidak bisa ditelusuri, atau login gagal massal. Rollback berarti kembali
  ke versi Workers sebelumnya (deployment Cloudflare berversi) dan antrean
  offline di perangkat tidak boleh terhapus oleh rollback.
- **Risiko peluncuran nyata:** pelatihan kasir non-teknis (mitigasi: alur kasir
  satu layar, seed katalog, pendampingan hari pertama), migrasi data awal dari
  buku/manual (Bagian 16), ketergantungan Cloudflare (mitigasi: data bisa
  diekspor dari D1; tidak ada fitur proprietary yang mengunci data), dan printer
  Bluetooth yang beragam (mitigasi: cetak browser selalu tersedia sebagai jalan
  keluar).

## 11. Asumsi, risiko, dan pertanyaan terbuka

**Asumsi** (ditandai sebagai asumsi, bukan fakta):

- A-1: Toko sasaran punya minimal satu HP Android yang bisa membuka browser
  modern dan memasang PWA.
- A-2: QRIS manual (QR toko ditampilkan, kasir menandai lunas) cukup untuk MVP;
  pelanggan tidak menuntut konfirmasi otomatis.
- A-3: Satu toko satu lokasi cukup untuk MVP; multi-cabang belum dibutuhkan.
- A-4: Biaya Cloudflare kelas gratis/awal cukup untuk skala pilot. **Gagal
  bila** batas D1/Workers kelas gratis terlampaui saat pilot; uji termurah:
  pantau pemakaian selama pilot dan cek halaman harga resmi Cloudflare sebelum
  membuka pendaftaran umum.

**Risiko utama**

| Risiko | Dampak | Mitigasi di PRD ini |
|---|---|---|
| Adapter Next.js di Cloudflare berubah arah (vinext vs OpenNext) | Scaffold Fase 1 bisa salah pilih dan mahal diganti | Spike kecil di awal Fase 1 sebelum mengunci adapter (Bagian 8) |
| Batas D1 (SQLite, `batch()`, tanpa koneksi persisten) | Query/transaksi yang biasa di PostgreSQL tidak bisa dipindah mentah | Skema dan query dirancang untuk D1 sejak awal; test terhadap D1 lokal |
| Konflik stok saat sinkronisasi offline | Stok server negatif atau transaksi ditolak diam-diam | Konflik ditandai untuk ditinjau pemilik (FR-31), tidak hilang |
| Bluetooth/kamera berbeda-beda di Android murah | Struk/scan gagal di perangkat tertentu | Jalan keluar selalu ada: cetak browser, pencarian manual |
| Akun kasir disalahgunakan | Diskon/void tanpa sepengetahuan pemilik | Persetujuan pemilik, audit log, akun bisa dinonaktifkan seketika |

**Pertanyaan terbuka** (beserta pemilik jawaban)

| ID | Pertanyaan | Pemilik | Dibutuhkan sebelum |
|---|---|---|---|
| Q-1 | ~~Repo `kasir-pinter-banget` dibuat publik atau privat?~~ **Terjawab 11 Des 2026: publik** (lihat D-8) | refi | Selesai |
| Q-2 | Setelah pilot, apakah QRIS otomatis via payment gateway (mis. Midtrans) dikejar, dan apakah refi punya NPWP pribadi untuk pendaftaran merchant? | refi | Perencanaan pasca-MVP |
| Q-3 | Apakah perlu riset kompetitor aplikasi kasir yang dipakai toko sasaran hari ini sebelum Fase 3? | refi | Fase 3 |
| Q-4 | Toko pilot pertama siapa, dan perangkat/printer apa yang mereka punya? | refi | Fase 6 (dan uji Bluetooth Fase 5) |

## 12. Bisnis, biaya, dan pasar

- **Estimasi usaha per fase** (estimasi kasar sesi kerja agent/developer, bukan
  janji tanggal): Fase 1 ±3–5 sesi termasuk spike, Fase 2 ±3–4, Fase 3 ±5–7,
  Fase 4 ±4–5, Fase 5 ±5–7, Fase 6 mengikuti temuan pilot.
- **Biaya jalan:** Cloudflare Workers + D1 + R2; asumsi kelas gratis cukup untuk
  pilot dan pemakaian awal, pemicu naik kelas adalah batas request/baris D1
  atau kebutuhan domain kustom. Angka pasti wajib dicek ke halaman harga resmi
  Cloudflare saat implementasi, bukan dari ingatan. Domain yang sudah dimiliki
  refi bisa dipakai bila refi memutuskan; belum diputuskan di PRD ini.
- **Monetisasi:** belum dimonetisasi pada MVP — keputusan eksplisit. Ditinjau
  ulang setelah pilot membuktikan nilai; opsi masa depan (langganan per toko)
  tidak dirancang sekarang.
- **Pasar dan alternatif:** alternatif nyata hari ini adalah pencatatan manual
  dan aplikasi kasir komersial yang sudah ada (Bagian 1). PRD ini tidak
  mengklaim pangsa pasar atau harga kompetitor; klaim semacam itu butuh riset
  bersumber (Q-3).

## 13. Kepatuhan dan privasi (Indonesia)

- **Data pribadi yang dikumpulkan seminimal mungkin:** nama dan email/username
  pengguna aplikasi; nama dan nomor WhatsApp pelanggan (opsional, untuk kasbon
  dan pengingat). Dasar dan tujuan: menjalankan layanan kasir toko yang
  bersangkutan sesuai UU PDP; data satu toko tidak dipakai untuk toko lain.
- **Retensi dan hak pengguna:** data transaksi disimpan selama akun toko aktif
  untuk keperluan laporan dan audit; pemilik bisa meminta ekspor dan penghapusan
  data tokonya, dan menghapus data pelanggan yang tidak lagi punya kasbon.
  Persetujuan pelanggan untuk menyimpan nomor WhatsApp adalah tanggung jawab
  toko; aplikasi menyediakan kolom opsional, bukan mewajibkan.
- **Pembayaran:** QRIS manual mengikuti aturan QRIS yang berlaku untuk merchant
  toko; bila kelak memakai payment gateway, detail API dan kewajiban merchant
  dicek ke dokumentasi resmi gateway saat implementasi.
- **Data sensitif** (password, token sesi, isi pembayaran) tidak pernah masuk
  log, analitik, audit log, atau contoh di dokumen.

## 14. Rencana analitik

Setiap metrik Bagian 2 punya event pembukti; properti tidak memuat data pribadi
atau sensitif (tanpa nama pelanggan, nomor WhatsApp, isi keranjang per orang,
atau kredensial).

| Event | Pemicu | Properti | Membuktikan metrik |
|---|---|---|---|
| `sale_completed` | Transaksi tertutup di kasir | `duration_ms`, `payment_method`, `item_count`, `offline` | Waktu transaksi tunai |
| `sale_synced` | Server menerima transaksi antrean offline | `queue_wait_ms`, `duplicate_rejected`, `conflict` | Transaksi offline hilang/dobel |
| `shift_opened` / `shift_closed` | Shift dibuka/ditutup | `variance_idr` saat tutup (agregat toko) | Selisih kas; toko aktif |
| `login_failed` | Login gagal | `reason_code` saja | Keamanan akun |
| `stock_low_shown` | Peringatan stok menipis tampil | `product_count` | Kegunaan peringatan stok |

## 15. Keamanan dan threat model ringkas

| Aset | Penyerang yang masuk akal | Jalur serangan utama | Mitigasi |
|---|---|---|---|
| Akun pemilik dan kasir | Orang luar, mantan kasir | Tebak password, sesi dicuri, akun nonaktif tetap masuk | Hash password lambat, rate limit login, cookie `httpOnly`, penonaktifan memutus sesi |
| Isolasi data antar toko | Pengguna toko lain | Mengubah `store_id`/id di request | `store_id` dari sesi, test isolasi tenant, otorisasi per objek di server |
| Uang dan stok | Kasir nakal, klien dimodifikasi | Total dimanipulasi, diskon/void sepihak, stok diubah tanpa jejak | Server hitung ulang total, persetujuan pemilik, mutasi stok dan audit log append-only |
| Antrean offline di perangkat | Perangkat hilang/dipakai orang lain | Transaksi palsu dikirim saat online | Transaksi terikat akun kasir dan shift; server memvalidasi ulang harga, stok, dan total |
| Foto produk dan unggahan | Pengguna jahat | Berkas berbahaya atau terlalu besar | Batas ukuran/tipe, disimpan di R2, tidak dieksekusi |
| Rahasia dan konfigurasi | Kebocoran repo | Secret ter-commit | Secret di penyimpanan aman Cloudflare, tidak di repo; pemindaian secret di CI |

Sebelum rilis, wajib audit memakai skill `refi_security_audit`; temuannya
ditutup atau risikonya diterima secara eksplisit oleh refi.

## 16. Operasional pasca-rilis

- **Dukungan:** kanal tunggal yang disepakati dengan toko pilot (mis. WhatsApp
  refi) dengan target respons sederhana pada jam kerja; masalah yang menghentikan
  jualan (tidak bisa login/transaksi) diprioritaskan di hari yang sama.
- **Backup dan restore:** ekspor D1 terjadwal (mis. mingguan selama pilot)
  disimpan di luar Cloudflare; uji restore ke database kosong minimal sekali
  sebelum rilis dan berkala sesudahnya. Backup yang belum pernah di-restore
  dianggap belum ada.
- **Migrasi data lama:** impor produk dan pelanggan dari CSV hasil ketikan
  manual, saldo kasbon awal sebagai entri pembuka, stok awal sebagai mutasi
  penyesuaian beralasan "stok awal". Hasil migrasi diverifikasi dengan mencocokkan
  jumlah produk, total saldo kasbon, dan contoh stok fisik.
- **Pemantauan:** error aplikasi dan kegagalan sinkronisasi tercatat dan
  diperiksa berkala; peringatan ditujukan ke refi. Indikator "belum terkirim"
  dan laporan konflik adalah pemantauan sisi toko.

## Lampiran A. Matriks ketertelusuran

| Story | FR terkait | Fase | Cara verifikasi |
|---|---|---|---|
| US-001 | FR-1, FR-6 | 1 | Test daftar + isolasi tenant; verifikasi visual |
| US-002 | FR-2, FR-3, FR-4 | 1 | Test login, rate limit, logout; verifikasi visual |
| US-003 | FR-5, FR-34 | 1 | Test izin peran di server; verifikasi visual |
| US-004 | FR-7, FR-8 | 2 | Test CRUD dan pencarian; verifikasi visual |
| US-005 | FR-9, FR-10 | 2 | Test mutasi stok dan ambang menipis; verifikasi visual |
| US-006 | FR-11 | 2 | Test seed hanya katalog kosong; verifikasi visual |
| US-007 | FR-12 | 3 | Test satu shift terbuka per akun; verifikasi visual |
| US-008 | FR-15, FR-16 | 3 | Test keranjang dan batas stok; verifikasi visual |
| US-009 | FR-17, FR-18, FR-35 | 3 | Test kembalian, total server, idempotensi; verifikasi visual |
| US-010 | FR-19 | 3 | Test split payment dan laporan metode; verifikasi visual |
| US-011 | FR-20, FR-34 | 3 | Test batas diskon dan persetujuan; verifikasi visual |
| US-012 | FR-21 | 4 | Test kasbon mengurangi stok tanpa kas; verifikasi visual |
| US-013 | FR-13, FR-14 | 3 | Test kas diharapkan dan selisih; verifikasi visual |
| US-014 | FR-22, FR-23 | 4 | Test pembayaran sebagian dan tolak lebih bayar; verifikasi visual |
| US-015 | FR-24 | 4 | Test angka laporan vs riwayat, batas hari WIB; verifikasi visual |
| US-016 | FR-25, FR-26, FR-34 | 4 | Test void membalik stok/kasbon/kas; verifikasi visual |
| US-017 | FR-27, FR-28, FR-29 | 5 | Uji offline di browser; antrean bertahan muat ulang |
| US-018 | FR-30, FR-31 | 5 | Uji 200 antrean + 20 duplikat = 180 tercatat |
| US-019 | FR-32 | 5 | Verifikasi visual struk; cetak Bluetooth manual di Android |
| US-020 | FR-33 | 5 | Verifikasi visual; pindai nyata manual di Android |
| — (lintas story) | FR-36 | 1–6 | Tinjauan keadaan kosong/gagal/offline tiap fase |

## Lampiran B. Catatan keputusan

| ID | Tanggal | Keputusan | Alasan | Alternatif yang ditolak |
|---|---|---|---|---|
| D-1 | 11 Des 2026 | Repo baru `refiaura/kasir-pinter-banget`, stack React Next.js + Cloudflare (Workers, D1, R2) | Keputusan refi; biaya jalan rendah, satu platform | Melanjutkan stack proyek kasir sebelumnya (Fastify + PostgreSQL) |
| D-2 | 11 Des 2026 | **Login akun untuk semua pengguna, tanpa PIN**, tanpa registrasi perangkat sebagai syarat masuk | Keputusan refi ("jangan pakai PIN, pakai login") | PIN kasir 6 digit di perangkat terdaftar (pola proyek sebelumnya) |
| D-3 | 11 Des 2026 | PRD dibuat dahulu, **belum dieksekusi**: repo belum dibuat, visibilitas menunggu refi (Q-1) | Keputusan refi ("buatkan dahulu jangan eksekusi") | Langsung membuat repo dan push |
| D-4 | 11 Des 2026 | Adapter Next.js di Cloudflare belum dikunci; spike vinext vs OpenNext di awal Fase 1 | Dokumentasi Cloudflare mengarahkan proyek baru ke vinext, OpenNext untuk pemeliharaan | Mengunci OpenNext dari awal tanpa bukti |
| D-5 | 11 Des 2026 | Fase pengerjaan dengan gerbang: berhenti di akhir tiap fase menunggu persetujuan refi | Pola kerja refi yang sudah terbukti di proyek sebelumnya | Mengerjakan semua fase sekaligus |
| D-6 | 11 Des 2026 | QRIS manual di MVP, payment gateway ditunda | Menghindari pendaftaran merchant sebelum pilot terbukti | Integrasi Midtrans sejak MVP |
| D-8 | 11 Des 2026 | Repo dibuat **publik** dan PRD v0.3 di-push sebagai `docs/PRD.md` beserta render diagram di `docs/diagrams/`; implementasi tetap menunggu persetujuan Fase 1 | Keputusan refi memilih opsi publik | Repo privat, atau langsung implementasi tanpa gerbang fase |
| D-7 | 11 Des 2026 | Diagram Mermaid di dokumen **dan** hasil render SVG di `diagrams/` ditautkan di bawah tiap blok | Flowchart sebagai teks tidak terbaca bentuknya oleh refi | Hanya blok Mermaid, atau hanya gambar yang tidak bisa diedit |

## Lampiran C. Glosarium

| Istilah | Arti di dokumen ini |
|---|---|
| Kasbon | Penjualan utang kepada pelanggan terdaftar; saldo dibayar kemudian, boleh sebagian |
| Shift | Masa kerja satu akun kasir dari buka (modal awal) sampai tutup (hitung pecahan dan selisih) |
| Struk | Bukti transaksi 58mm, dicetak atau dikirim via WhatsApp; nomornya unik per toko |
| Nota perangkat | Nomor sementara transaksi offline dari perangkat, diganti/didampingi nomor struk server setelah sinkron |
| Stok menipis | Stok produk di bawah ambang yang ditetapkan pemilik |
| Void | Pembatalan transaksi yang membalik stok, kasbon, dan kas, tercatat di audit log |
| Antrean offline | Transaksi yang tersimpan lokal dan belum terkirim ke server |
| Idempoten | Pengiriman ulang transaksi yang sama tidak menggandakan catatan, stok, atau kas |
| Tenant | Satu toko beserta seluruh data dan penggunanya, terisolasi dari toko lain |
| Phase-gate | Gerbang akhir fase: berhenti, laporkan bukti, tunggu persetujuan refi sebelum fase berikutnya |
