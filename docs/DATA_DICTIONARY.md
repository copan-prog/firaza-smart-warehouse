# Data Dictionary — Firaza Smart Warehouse & Inventory Management (`A26-CS313`)

Dokumen ini menjadi kamus data resmi untuk **5 tabel inti PostgreSQL Cloud (Neon)**, **2 helper views**, fitur *Machine Learning* (Backup AE), dan label 3 kelas prioritas restock.

- **Dialect**: PostgreSQL 15/16/18+ (Neon Cloud Free Tier; cadangan PostgreSQL lokal Docker)
- **Zona Waktu**: `Asia/Jakarta` (WIB / UTC+7); seluruh timestamp bertipe `TIMESTAMPTZ` dan diagregasi per tanggal kalender WIB.
- **Konvensi Numerik**: Kuantitas stok bertipe `INTEGER` (`>= 0`). Metrik turunan bertipe `DOUBLE PRECISION` agar aman di-parse sebagai `number` di Node.js (`pg`) dan `float` di Python (`psycopg`).

---

## 1. Ringkasan Objek Database (`schema.sql`)

| No | Nama Objek | Tipe | Peran Utama | Referensi Desain Figma |
| :-: | :--- | :--- | :--- | :--- |
| 1 | `items` | `BASE TABLE` | Master data Barang Jadi & Bahan Kemasan (`is_active` mendukung *soft delete*) | `/items`, `/dashboard` KPI 1, `Overlay · Tambah/Edit/Hapus item` |
| 2 | `product_packaging_map` | `BASE TABLE` | Relasi *many-to-many* kebutuhan komponen kemasan per 1 unit Barang Jadi | `/items` (`Atur kemasan`), `/dashboard` KPI 4, `Overlay · Relasi kemasan` |
| 3 | `stock_movements` | `BASE TABLE` | Log mutasi harian (`Stock-In` / `Stock-Out`) lintas kanal, supplier, & sumber order | `/transactions`, `/dashboard` Grafik `Report Stock` |
| 4 | `stock_opname` | `BASE TABLE` | Jejak audit pemeriksaan stok fisik gudang (`Selisih = Fisik - Sistem`) | `/stock-opname` |
| 5 | `ai_predictions_log` | `BASE TABLE` | Riwayat hasil klasifikasi 3 kelas ML, metrik 30 hari, & ringkasan Gen-AI | `/dashboard` AI Card & Tabel Prioritas, `Overlay · Alasan AI` |
| V1 | `v_packaging_bottleneck` | `VIEW` *(read-only)* | Agregasi kapasitas rakit paket (`MIN(FLOOR(pkg.current_stock / qty_per_unit))`) | KPI `Bottleneck kemasan` & modal `Relasi kemasan` |
| V2 | `v_item_features_live` | `VIEW` *(read-only)* | Kalkulasi live fitur 7 hari & 30 hari WIB untuk inference ML | Payload `/predict` & fallback rule |

---

## 2. Kamus Kolom per Tabel

### 2.1 Tabel `items`

| Kolom | Tipe PostgreSQL | Null | Default | Constraint / Index | Deskripsi Bisnis & Aturan | Contoh |
| :--- | :--- | :---: | :--- | :--- | :--- | :--- |
| `id` | `INTEGER` | NO | `IDENTITY` | `PRIMARY KEY` | ID unik internal item | `1` |
| `sku` | `VARCHAR(32)` | NO | - | `CHECK (btrim(sku) <> '')`, `UNIQUE INDEX` parsial `WHERE is_active = TRUE` | Kode SKU unik item aktif (dinormalisasi huruf kapital tanpa spasi pinggir) | `"BJ-001"` |
| `name` | `VARCHAR(120)` | NO | - | `CHECK (btrim(name) <> '')` | Nama item yang tampil di UI dan dropdown | `"Handuk Bordir"` |
| `category` | `VARCHAR(32)` | NO | - | `CHECK (category IN ('Barang Jadi', 'Bahan Kemasan'))` | Klasifikasi kategori inventori Firaza | `"Barang Jadi"` |
| `unit` | `VARCHAR(24)` | NO | `'pcs'` | `CHECK (btrim(unit) <> '')` | Satuan hitung inventori (`pcs`, `roll`, `box`, `pack`) | `"pcs"` |
| `initial_stock` | `INTEGER` | NO | `0` | `CHECK (initial_stock >= 0)` | Stok awal saat item didaftarkan atau awal periode simulasi | `120` |
| `current_stock` | `INTEGER` | NO | `0` | `CHECK (current_stock >= 0)` | Stok sistem terkini (`initial + IN - OUT + opname_diff`) | `84` |
| `min_stock` | `INTEGER` | NO | `0` | `CHECK (min_stock >= 0)` | Batas minimum aman (*safety stock*) acuan peringatan restock | `30` |
| `supplier_name` | `VARCHAR(120)` | NO | `''` | - | Nama supplier pemasok utama item (input modal `Tambah/Edit Item`) | `"Zara Shopia"` |
| `unit_price` | `INTEGER` | NO | `0` | `CHECK (unit_price >= 0)` | Harga satuan acuan dalam Rupiah / IDR (dipakai di `Inventory`, `Mengatur Kemasan`, & `Audit Stock`) | `20000` |
| `is_active` | `BOOLEAN` | NO | `TRUE` | `INDEX (is_active, category, id)` | Penanda SKU aktif (*soft delete* menjaga riwayat tetap utuh) | `true` |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | - | Waktu pembuatan master item | `"2024-11-30T07:30:00+07:00"` |
| `updated_at` | `TIMESTAMPTZ` | NO | `NOW()` | Trigger `trg_items_updated_at` | Waktu terakhir metadata/stok diperbarui | `"2026-11-29T17:45:00+07:00"` |
| `deleted_at` | `TIMESTAMPTZ` | YES | `NULL` | `chk_items_deleted_consistency` | Diisi `NOW()` saat *soft delete*; `NULL` jika aktif | `null` |

---

### 2.2 Tabel `product_packaging_map`

| Kolom | Tipe PostgreSQL | Null | Default | Constraint / Index | Deskripsi Bisnis & Aturan | Contoh |
| :--- | :--- | :---: | :--- | :--- | :--- | :--- |
| `id` | `INTEGER` | NO | `IDENTITY` | `PRIMARY KEY` | ID unik relasi kemasan | `1` |
| `finished_item_id` | `INTEGER` | NO | - | `FK -> items(id) ON DELETE CASCADE`, `INDEX` | ID item `'Barang Jadi'` (dijaga trigger `trg_ppm_validate_categories`) | `1` |
| `packaging_item_id` | `INTEGER` | NO | - | `FK -> items(id) ON DELETE RESTRICT`, `INDEX` | ID item `'Bahan Kemasan'` (dijaga trigger `trg_ppm_validate_categories`) | `4` |
| `qty_per_unit` | `INTEGER` | NO | `1` | `CHECK (qty_per_unit > 0)` | Jumlah bahan kemasan untuk merakit 1 unit Barang Jadi | `1` |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | - | Waktu relasi dibuat | `"2026-09-28T07:30:00+07:00"` |
| `updated_at` | `TIMESTAMPTZ` | NO | `NOW()` | Trigger `trg_ppm_updated_at` | Waktu relasi terakhir diubah | `"2026-09-28T07:30:00+07:00"` |

---

### 2.3 Tabel `stock_movements`

| Kolom | Tipe PostgreSQL | Null | Default | Constraint / Index | Deskripsi Bisnis & Aturan | Contoh |
| :--- | :--- | :---: | :--- | :--- | :--- | :--- |
| `id` | `INTEGER` | NO | `IDENTITY` | `PRIMARY KEY` | ID unik log mutasi | `101` |
| `item_id` | `INTEGER` | NO | - | `FK -> items(id) ON DELETE RESTRICT`, `INDEX` | Referensi ke `items.id` | `3` |
| `movement_type` | `VARCHAR(16)` | NO | - | `CHECK (movement_type IN ('Stock-In', 'Stock-Out'))` | Jenis mutasi masuk atau keluar gudang | `"Stock-Out"` |
| `quantity` | `INTEGER` | NO | - | `CHECK (quantity > 0)` | Jumlah unit bergerak (bilangan bulat `> 0`) | `6` |
| `channel` | `VARCHAR(120)` | NO | - | `CHECK (btrim(channel) <> '')`, `INDEX`, `INDEX (movement_type, channel)` | Sumber pemasokan atau kanal/sumber order (mendukung ketikan nilai baru dari dropdown FE/BE via `SELECT DISTINCT` serta 5 kanal dasar simulasi) | `"TikTok Shop"` / `"Toko ABC"` |
| `counterparty` | `VARCHAR(120)` | NO | `''` | - | Nama toko pemasok (`Stock-In`, mis. `"Toko ABC"`) atau nama pemesan/sumber order (`Stock-Out`, mis. `"Aldi Irawan"`) | `"Aldi Irawan"` |
| `unit_price` | `INTEGER` | NO | `0` | `CHECK (unit_price >= 0)` | Harga satuan per unit saat transaksi berlangsung (Rupiah / IDR) | `20000` |
| `total_price` | `INTEGER` | NO | `0` | `CHECK (total_price >= 0)` | Nilai total transaksi dalam Rupiah (`Total Harga` di KPI `Stock-In` / `Stock-Out`) | `45000` |
| `notes` | `TEXT` | NO | `''` | - | Nomor PO supplier dinamis per tahun (`PO-YYYY-xxx`) atau ID pesanan kanal | `"PO-2025-041"` / `"#TTS-121-BK001"` |
| `resulting_stock` | `INTEGER` | NO | - | `CHECK (resulting_stock >= 0)` | Snapshot saldo tepat setelah mutasi diproses | `12` |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | `INDEX (created_at DESC, movement_type)` | Timestamp kejadian mutasi (WIB) | `"2026-11-26T12:15:00+07:00"` |

---

### 2.4 Tabel `stock_opname`

| Kolom | Tipe PostgreSQL | Null | Default | Constraint / Index | Deskripsi Bisnis & Aturan | Contoh |
| :--- | :--- | :---: | :--- | :--- | :--- | :--- |
| `id` | `INTEGER` | NO | `IDENTITY` | `PRIMARY KEY` | ID unik audit opname | `3` |
| `item_id` | `INTEGER` | NO | - | `FK -> items(id) ON DELETE RESTRICT`, `INDEX` | Referensi ke `items.id` | `3` |
| `system_stock` | `INTEGER` | NO | - | `CHECK (system_stock >= 0)` | Stok tercatat di sistem tepat sebelum opname | `14` |
| `actual_stock` | `INTEGER` | NO | - | `CHECK (actual_stock >= 0)` | Stok fisik aktual hasil penghitungan staf | `12` |
| `difference` | `INTEGER` | NO | - | `CHECK (difference = actual_stock - system_stock)` | **Rumus Terkunci**: `actual_stock - system_stock` | `-2` |
| `reason` | `TEXT` | NO | - | `CHECK (btrim(reason) <> '')` | Alasan selisih wajib diisi (non-kosong) | `"2 box penyok saat penyimpanan"` |
| `audited_at` | `TIMESTAMPTZ` | NO | `NOW()` | - | Waktu pelaksanaan audit fisik (WIB) | `"2026-11-25T10:15:00+07:00"` |

---

### 2.5 Tabel `ai_predictions_log`

| Kolom | Tipe PostgreSQL | Null | Default | Constraint / Index | Deskripsi Bisnis & Aturan | Contoh |
| :--- | :--- | :---: | :--- | :--- | :--- | :--- |
| `id` | `INTEGER` | NO | `IDENTITY` | `PRIMARY KEY` | ID unik log prediksi | `16` |
| `item_id` | `INTEGER` | NO | - | `FK -> items(id) ON DELETE CASCADE`, `INDEX` | Item yang dievaluasi | `3` |
| `predicted_status` | `VARCHAR(24)` | NO | - | `CHECK (predicted_status IN ('Safe', 'Need Attention', 'Restock Priority'))` | Label kelas hasil model AI | `"Restock Priority"` |
| `avg_daily_out_7d` | `DOUBLE PRECISION` | NO | `0` | `CHECK (avg_daily_out_7d >= 0)` | Rata-rata keluar harian 7 hari terakhir | `6.14` |
| `avg_daily_out_30d` | `DOUBLE PRECISION` | NO | `0` | `CHECK (avg_daily_out_30d >= 0)` | Rata-rata keluar harian 30 hari terakhir (Drawer AI) | `6.0` |
| `days_of_supply` | `DOUBLE PRECISION` | NO | `0` | `CHECK (days_of_supply >= 0)` | Estimasi hari habis (`current_stock / avg_daily_out_30d`, cap `99.0` jika `0`) | `2.0` |
| `pct_of_min_stock` | `DOUBLE PRECISION` | NO | `0` | `CHECK (pct_of_min_stock >= 0)` | Persentase stok vs batas minimum | `30.0` |
| `model_name` | `VARCHAR(64)` | NO | - | `CHECK (btrim(model_name) <> '')` | Nama model ML / baseline | `"RandomForestClassifier"` |
| `confidence` | `DOUBLE PRECISION` | YES | `NULL` | `CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1))` | Probabilitas prediksi tertinggi (`predict_proba`) | `0.95` |
| `reason_text` | `TEXT` | NO | - | `CHECK (btrim(reason_text) <> '')` | Penjelasan faktor status berbasis angka SQL nyata | `"Stok 12 pcs (30.0% dari min 40 pcs)..."` |
| `recommendation_text` | `TEXT` | NO | - | `CHECK (btrim(recommendation_text) <> '')` | Saran tindak lanjut konkret untuk staf | `"Prioritaskan pengadaan minimal 28 pcs..."` |
| `ai_summary` | `TEXT` | NO | `''` | - | Ringkasan kondisi gudang untuk batch terkait | `"Dari 8 SKU aktif, 3 item berstatus..."` |
| `summary_source` | `VARCHAR(32)` | NO | `'fallback_rule_sql'` | `CHECK (summary_source IN (...))` | Penanda jujur sumber ringkasan (`gemini_api`, `fallback_rule_sql`, dll.) | `"gemini_api"` |
| `analysis_batch_id` | `VARCHAR(64)` | YES | `NULL` | `INDEX (analysis_batch_id)` | ID pengelompokan 1 kali eksekusi analisis | `"seed-a1b2c3"` |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | - | Waktu analisis disimpan | `"2026-11-26T09:41:00+07:00"` |

---

## 3. Kamus Fitur Model ML & Aturan Pelabelan 3 Kelas

| Fitur Input Model (`v1`) | Tipe | Rumus & Penanganan Nol / *Cold-Start* |
| :--- | :--- | :--- |
| `current_stock` | `int` | Saldo pada tanggal `cutoff` (`initial_stock` bila belum ada mutasi) |
| `min_stock` | `int` | Batas minimum aman dari `items.min_stock` |
| `pct_of_min_stock` | `float` | `round((current_stock / min_stock) * 100.0, 1)` (`100.0` jika `min_stock == 0` & `current_stock > 0`, else `0.0`) |
| `avg_daily_out_7d` | `float` | `round(SUM(Stock-Out [cutoff-6d, cutoff]) / 7.0, 2)` |
| `avg_daily_out_30d` | `float` | `round(SUM(Stock-Out [cutoff-29d, cutoff]) / 30.0, 2)` |
| `days_of_supply` | `float` | `round(current_stock / avg_daily_out_30d, 1)` (`99.0` jika `avg_daily_out_30d <= 0`) |
| `is_packaging` | `int` | `1` jika `category == 'Bahan Kemasan'`, else `0` |

**Definisi 3 Kelas Target (`predicted_status`)**:
- `Restock Priority`: `current_stock == 0` OR `pct_of_min_stock < 100.0` OR `days_of_supply <= 3.0`
- `Need Attention`: bukan `Restock Priority`, DAN (`pct_of_min_stock <= 125.0` OR `days_of_supply <= 7.0`)
- `Safe`: `pct_of_min_stock > 125.0` AND `days_of_supply > 7.0`
