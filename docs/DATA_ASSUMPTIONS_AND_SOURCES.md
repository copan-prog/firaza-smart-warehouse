# Sumber Data, Asumsi Simulasi, & Keterbatasan — Firaza (`A26-CS313`)

Dokumen ini disusun untuk mematuhi aturan wajib **ASAH 2026 Capstone Playbook** dan **Checklist Tech Stack (`TS-M10`, `TS-S32`, `TS-S34`)**:
> *Dilarang menyajikan data simulasi/dummy atau data publik seolah-olah merupakan data operasional nyata UMKM, dan seluruh sumber serta asumsi pembuatannya wajib didokumentasikan secara transparan.*

---

## 1. Status Data & Sumber Referensi

1. **Data Operasional Rahasia Firaza Tidak Digunakan**:
   - Sesuai dokumen *Use Case UMKM - Firaza: Smart Warehouse & Inventory Management* (hal. 5), data inventory dan riwayat transaksi aktual milik mitra Firaza tidak disediakan demi kerahasiaan data usaha.
   - Seluruh angka stok, riwayat mutasi, dan catatan stock opname dalam database prototipe adalah **data simulasi sintetis terdokumentasi** (*synthetic operational simulation*).
2. **Sumber Referensi Domain & Kalibrasi**:
   - **Profil Bisnis Mitra (Firaza)**: Retail *hampers & personalized gifts* (produk utama handuk bordir, handuk mandi, sajadah, kartu ucapan, pouch kanvas, serta bahan kemasan box hampers, pita satin, dan paper bag); ~99% penjualan melalui kanal online (`Shopee`, `TikTok Shop`, `Website`) dan `WhatsApp` untuk pemesanan jumlah besar/korporat.
   - **Acuan Struktur UI & SKU Prototipe**: Desain Figma resmi tim FS (*Firaza · Inventory Intelligence*, 8 SKU aktif `BJ-001..BJ-005` dan `BK-001..BK-003`).
   - **Kalibrasi Musiman & Pola Retail Indonesia (2 Tahun / 730 Hari)**: Mengadopsi dinamika musiman tahunan bisnis hampers Indonesia (puncak Ramadan/Idulfitri 2025 & 2026, cool-down pasca Lebaran, Natal & Tahun Baru, kampanye twin-date marketplace `9.9/10.10/11.11/12.12`, akhir pekan, gajian tanggal 25–27, serta pemisahan order eceran 1–3 pcs di marketplace vs *bulk order* 4–10 pcs di WhatsApp).

---

## 2. Mengapa Rentang Data Simulasi `730 Hari / 2 Tahun` (`>= 35 Hari` Wajib)?

| Alasan Teknis & Bisnis | Penjelasan Konkret |
| :--- | :--- |
| **1. Memenuhi Batas `>= 35 Hari` dengan Jendela Rolling 30 Hari Utuh** | Fitur utama di Figma (`avg_daily_out_30d`, `days_of_supply`) memakai jendela **30 hari ke belakang**. Dengan **730 hari (`30 hari warm-up + 701 hari snapshot penuh`)**, tersedia **`5.608` baris snapshot harian ML** dengan jendela 30 hari utuh tanpa bias *cold-start* dan tanpa *data leakage*. |
| **2. Menangkap Efek Musiman Tahunan Khas Hampers (`2024–2026`)** | Data 2 tahun penuh menangkap **2 siklus Ramadan/Idulfitri** (Mar 2025 & Feb–Mar 2026), **2 musim Natal & Tahun Baru** (Des 2024 & Des 2025), tren pertumbuhan YoY ringan (`~0.88 -> 1.12`), serta periode landai pasca Lebaran. |
| **3. Riwayat Audit Fisik (`stock_opname`) Konsisten Sepanjang 2 Tahun** | Mencakup **26 catatan `stock_opname`** (`23` audit bulanan historis dari Jan 2025 s.d. Nov 2026 + `3` audit terbaru Des 2026 sesuai Figma), sehingga tidak ada kekosongan histori audit di 1,5 tahun pertama. |
| **4. Granularitas Order, PO Dinamis, Supplier & Harga (`15.770` Mutasi Bersih)** | Permintaan harian dipecah per order individual (`Shopee`/`TikTok`/`Website` 1–3 pcs; `WhatsApp` 4–10 pcs), kode PO mengikuti tahun transaksi (`PO-2024-001..006`, `PO-2025-001..271`, `PO-2026-001..261`), dan dilengkapi `supplier_name`, `counterparty`, `unit_price`, serta `total_price` (Rupiah) selaras desain UI/UX terbaru tanpa mengubah struktur data inti. |
| **5. KPI & UI Figma Terjaga 100%** | Jumlah SKU aktif tetap **8 SKU** persis seperti mockup Figma FS (`Restock Priority = 3`, `Need Attention = 2`, `Safe = 3`, `Bottleneck kemasan = 2`). |

---

## 3. Asumsi Pembuatan Dataset Simulasi (`Opsi 1: 8 SKU × 730 Hari`, 5 Kanal)

| Aspek Simulasi | Nilai / Aturan yang Ditetapkan | Detail & Hasil Aktual di Dataset Bersih |
| :--- | :--- | :--- |
| **Rentang Waktu** | **730 hari kalender WIB** (`2024-12-10` s.d. `2026-12-09`) | `15.770` transaksi bersih (`538` `Stock-In` + `15.232` `Stock-Out`), seluruh 730 hari aktif terisi. |
| **Seed Reproduksibilitas** | `RNG_SEED = 20260313` (+ `RNG_SEED+1` untuk metadata harga/counterparty) | Menjamin generator deterministik dan dapat direproduksi ulang oleh DS 1, DS 2, FS, dan Asesor. |
| **Jumlah SKU Awal** | **8 SKU Aktif** (`5 Barang Jadi`, `3 Bahan Kemasan`) | `BJ-001..BJ-005`, `BK-001..BK-003` + `4` relasi di `product_packaging_map`. |
| **Supplier & Harga Acuan (`items`)** | Harga satuan acuan (IDR) & pemasok utama per SKU selaras Figma | Contoh: `BJ-001` (`CV Tekstil Harmoni`, Rp 20.000), `BJ-002` (`Tenun Berkah Mandiri`, Rp 35.000), `BK-001` (`Zara Shopia`, Rp 2.000), `BK-002` (`Toko ABC`, Rp 2.000), `BK-003` (`Mitra Kemas Nusantara`, Rp 3.500), `BJ-003` (`Percetakan Indah`, Rp 1.500), `BJ-004` (`CV Tekstil Harmoni`, Rp 45.000), `BJ-005` (`Konveksi Karya Jaya`, Rp 18.000). |
| **Distribusi Kanal (`Stock-Out`)** | `Shopee` (`7.676` tx / `11.241` pcs, rata-rata `1.46`, `Rp 170.315.000`), `TikTok Shop` (`5.227` tx / `7.681` pcs, rata-rata `1.47`, `Rp 113.306.500`), `Website` (`1.766` tx / `2.630` pcs, rata-rata `1.49`, `Rp 37.418.000`), `WhatsApp` (`563` tx / `2.848` pcs, rata-rata **`5.06` pcs/order**, `Rp 32.000.000`) | Total nilai `Stock-Out` = `Rp 353.039.500`; `counterparty` WhatsApp memakai nama pemesan realistis (termasuk `"Aldi Irawan"`). |
| **Kanal Pemasokan (`Stock-In`)** | `Supplier` (`538` PO / `23.883` pcs, rata-rata `44.39` pcs/PO, total `Rp 246.273.000`) | Catatan PO per tahun: `PO-2024-xxx` (`6`), `PO-2025-xxx` (`271`), `PO-2026-xxx` (`261`). `counterparty` berisi pemasok spesifik (`Zara Shopia`, `Toko ABC`, dll.), sementara `channel` awal `'Supplier'` dan siap menerima input ketikan baru user (`btrim(channel) <> ''`). |
| **Efek Musiman Tahunan** | Ramadan/Idulfitri (`1.65x–2.20x` H-28 s.d. H-3), pasca Lebaran (`0.72x`), Nataru `10–31 Des` (`1.35x–1.60x`), twin-date (`1.45x`), weekend (`1.32x`), gajian (`1.25x`), & lonjakan 7 hari terakhir `Paper Bag` + `Kartu Ucapan` (`1.30x`) | Terlihat jelas pada puncak penjualan bulanan penuh: Mar 2025 (`1.462` pcs), Des 2025 (`1.392` pcs), Mar 2026 (`1.318` pcs), vs bulan landai Apr 2025 (`783` pcs). |
| **Rekonsiliasi Stock Opname** | **26 peristiwa `stock_opname`** (`2025-01-03` s.d. `2026-12-08`) | Disisipkan kronologis ke saldo berjalan sehingga invarian `current_stock == initial_stock + IN - OUT + opname_diff` tepat **0 selisih**. |
| **Keadaan Akhir Hari ke-730** | `3 Restock Priority` (`Box Hampers` 12/40, `Pita Satin` 8/20, `Sajadah` 18/30), `2 Need Attention` (`Paper Bag` 28/25, `Kartu Ucapan` 55/50), `3 Safe` (`Handuk Bordir` 84/30, `Handuk Mandi` 120/40, `Pouch Kanvas` 60/20) | Tampilan awal web menampilkan *bottleneck kemasan = 2* (`Handuk Bordir` maks. `8` paket, `Sajadah` maks. `12` paket) dan metrik 30 hari persis sesuai Figma FS. |

---

## 4. Simulasi Anomali Data Mentah untuk Tahap *Data Wrangling* (`Assessing & Cleaning`)

Skrip `generate_simulation.py` menyisipkan **13 baris kotor + inkonsistensi teks** ke folder `data/raw/` untuk diuji dan dibersihkan oleh `wrangling_clean.py` dan notebook `01_data_wrangling_firaza.ipynb`:
1. Duplikat SKU dengan spasi & huruf kecil (`" bj-001 "`), spasi pada `supplier_name`, `min_stock = -5`, serta `unit_price = -5000` pada `items` (`3` baris ditolak).
2. Inkonsistensi spasi/kapitalisasi kanal (`"shopee "`, `"tiktok shop"`) dan SKU (`" bk-001 "`) pada `stock_movements` (dinormalisasi).
3. Kuantitas `<= 0` (`0` dan `-10`), `channel` kosong (`"   "`), tipe mutasi invalid (`"Adjustment"`), *orphan* SKU (`"UNKNOWN-99"`), `Stock-Out` berlebih (`999`), harga negatif (`unit_price = -500`, `total_price = -1000`), serta timestamp kosong pada `stock_movements` (`8` baris ditolak).
4. `stock_opname` dengan `reason` kosong (`"   "`) serta ketidaksesuaian rumus `difference != actual_stock - system_stock` (`2` baris ditolak).

---

## 5. Keterbatasan Solusi & Data Simulasi

1. **Kalibrasi Simulasi Berbasis Domain, Bukan Data POS Rahasia**: Meskipun sudah memodelkan siklus tahunan 2 tahun (Ramadan, Nataru, twin-date), angka transaksi tetap bersifat simulasi; implementasi produksi di Firaza memerlukan kalibrasi ulang menggunakan data POS/ERP aktual Firaza atas persetujuan mitra.
2. **Jumlah SKU Tetap 8 SKU Figma**: Model ML mempelajari dinamika waktu 2 tahun yang kaya pada 8 SKU inti Firaza; penambahan SKU baru di masa depan oleh staf melalui menu `/items` akan terus memperkaya data historis di PostgreSQL Neon.
3. **Sifat Pendukung Keputusan (*Decision Support Only*)**: Status prediksi dan ringkasan Gen-AI hanya berupa rekomendasi pemantauan, bukan sistem pembelian otomatis ke supplier.
