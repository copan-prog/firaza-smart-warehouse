# Smart Warehouse & Inventory Management - Firaza

Capstone Project **Asah 2026** (led by Dicoding supported by GoTo)  
**ID Tim:** `A26-CS313`  
**Mitra UMKM:** Firaza (Retail Hampers & Personalized Gifts)

---

## Ringkasan Proyek

Prototipe aplikasi web *Smart Warehouse & Inventory Management* untuk membantu pemilik dan staf operasional UMKM Firaza memantau stok barang jadi (handuk, sajadah, kartu ucapan, pouch) dan bahan kemasan (box hampers, pita satin, paper bag) secara terpusat. Sistem ini mengintegrasikan pencatatan mutasi stok (*Stock-In*, *Stock-Out* dengan pemotongan kemasan otomatis, dan *Stock Opname*), ekspor laporan Excel (`.xlsx`), deteksi *packaging bottleneck*, klasifikasi deteksi dini risiko stok 3 hari ke depan berbasis Machine Learning (**XGBoost H=3**: `Safe`, `Need Attention`, `Restock Priority`), serta asisten inventori **Agent Rara**.

---

## Fitur Utama

1. **Dashboard KPI & Prioritas Restock:** Menampilkan Total Item, jumlah item `Restock Priority`, `Need Attention`, `Bottleneck Kemasan`, daftar prioritas restock beserta pop-up Alasan Prioritas, dan grafik *Report Stock* bulanan.
2. **Inventory & Relasi Kemasan:** Pengelolaan master item Barang Jadi dan Bahan Kemasan serta pemetaan relasi komponen kemasan untuk menghitung kapasitas rakit paket maksimal secara otomatis.
3. **Transaksi Stock & Ekspor Excel:** Pencatatan *Stock-In* dan *Stock-Out* (pemotongan bahan kemasan otomatis saat penjualan barang jadi), validasi saldo anti-negatif, serta ekspor laporan ke `.xlsx`.
4. **Audit Fisik (Stock Opname):** Pencatatan hasil hitung fisik gudang, perhitungan selisih otomatis, penyelarasan stok, dan ekspor rekap audit ke `.xlsx`.
5. **Prediksi Risiko Stok ML (FastAPI + XGBoost H=3):** Layanan *inference* mandiri pada `ai-service/` yang terhubung ke Express `backend/` untuk memperbarui tabel `ai_predictions_log` secara otomatis saat stok berubah maupun melalui endpoint refresh massal.
6. **Asisten Inventori (Agent Rara) & Autentikasi:** Panel obrolan terhubung ke backend (`/api/ai/chat`) untuk menjawab ringkasan stok, daftar prioritas restock, bottleneck kemasan, serta anomali mutasi secara *real-time* dari PostgreSQL.

---

## Tech Stack

- **Frontend:** React 19, Vite 8, Tailwind CSS 4, React Router 7, Lucide React, `write-excel-file` (deploy: Vercel)
- **Backend:** Node.js, Express 5, `pg`, `cors`, `dotenv` (deploy: Vercel Serverless)
- **Database:** PostgreSQL Cloud (Neon) dengan 5 tabel inti, trigger, dan 2 SQL view (`v_item_features_live`, `v_packaging_bottleneck`)
- **AI / ML Service:** Python 3.12, FastAPI, Uvicorn, Pydantic v2, XGBoost 3.4.1, Scikit-learn 1.10.0, Joblib 1.6.0, Pandas, NumPy (deploy: Docker / Railway / Render)
- **Data Science & Eksperimen:** Python (`uv`, Jupyter Notebook, Pandas, NumPy, Matplotlib, Seaborn, Scikit-learn, XGBoost)

---

## Arsitektur & Struktur Repositori (Monorepo)

```text
firaza-smart-warehouse/
├── frontend/          # Aplikasi web antarmuka pengguna (React + Vite + Tailwind CSS) [FS]
├── backend/           # REST API Express.js, autentikasi, Agent Rara, & integrasi ML [FS]
├── ai-service/        # REST Inference API FastAPI + model XGBoost H=3 + Swagger /docs [DS/AE]
├── database/          # Skema DDL PostgreSQL Neon (5 tabel, trigger, 2 view) & skrip verifikasi [DS]
├── data/              # Dataset simulasi 2 tahun (raw, processed siap Neon, & laporan wrangling) [DS]
├── ds_ml/             # Notebook wrangling, EDA, modeling RF & XGBoost, serta laporan metrik [DS]
├── docs/              # Pertanyaan Bisnis, Data Dictionary, Asumsi & Sumber Data, QA Log
├── .env.example       # Template konfigurasi environment (JANGAN commit .env)
├── .gitignore
└── README.md
```

---

## Dokumentasi Model Machine Learning (Prediksi Risiko Stok)

### 1. Permasalahan yang Diselesaikan Model
Pada operasional UMKM hampers seperti Firaza, aturan statis berbasis stok hari ini saja sering terlambat memberi peringatan ketika permintaan sedang melonjak (misalnya akhir pekan, masa gajian, atau pesanan jumlah besar melalui WhatsApp). Akibatnya, barang jadi maupun bahan kemasan baru disadari menipis saat stok sudah di bawah batas minimum.

Model klasifikasi Machine Learning dikembangkan untuk **mendeteksi secara dini risiko stok pada horizon `H = 3` hari ke depan** ke dalam 3 kelas status operasional:
- **`Restock Priority`:** proyeksi stok 3 hari ke depan `<= 0` atau `< 100%` dari `min_stock`.
- **`Need Attention`:** proyeksi stok 3 hari ke depan berada di rentang `100%` sampai `125%` dari `min_stock`.
- **`Safe`:** proyeksi stok 3 hari ke depan `> 125%` dari `min_stock`.

Horizon `H = 3` hari dipilih dibanding `H = 7` hari karena pada `H = 7` lebih dari 90% sampel jatuh ke `Restock Priority` sehingga memicu *alert fatigue*, sedangkan `H = 3` memberi peringatan dini yang seimbang dan langsung dapat ditindaklanjuti staf gudang.

### 2. Sumber Data, Preprocessing, & Daftar Library
- **Sumber Data:** Dataset simulasi sintetis selama **730 hari (2 tahun, Desember 2024 sampai Desember 2026)** untuk **8 SKU inti Firaza** (5 Barang Jadi dan 3 Bahan Kemasan) yang dikalibrasi dari hasil wawancara dan profil operasional mitra UMKM Firaza (mencakup 15.770 transaksi mutasi stok dan catatan stock opname). Seluruh asumsi dan keterbatasan data sintetis terdokumentasi di `docs/DATA_ASSUMPTIONS_AND_SOURCES.md` dan `docs/DATA_DICTIONARY.md`.
- **Preprocessing & Pencegahan Data Leakage:**
  - Validasi kualitas data, konsistensi akuntansi saldo harian, dan penanganan pembagian nol pada `pct_of_min_stock` dan `days_of_supply` (cap `99.0` hari jika laju keluar `0`).
  - Rekonstruksi snapshot harian berbasis zona waktu WIB (`Asia/Jakarta`), melewati 29 hari *warmup* pertama agar jendela rata-rata 30 hari penuh, menghasilkan **5.584 baris snapshot berlabel** (`H = 3`).
  - Pembagian data secara **kronologis (*time-aware split*) 70% / 15% / 15%** tanpa pengacakan untuk mencegah kebocoran informasi masa depan (*data leakage*):
    - **Train Set:** 3.904 baris (`2025-01-08` s.d. `2026-05-10`, 488 hari)
    - **Validation Set:** 840 baris (`2026-05-11` s.d. `2026-08-23`, 105 hari)
    - **Test Set (Holdout):** 840 baris (`2026-08-24` s.d. `2026-12-06`, 105 hari)
- **Library & Tools Utama:**
  - Python `3.12`, `pandas`, `numpy`, `scikit-learn 1.10.0`, `xgboost 3.4.1`, `joblib 1.6.0`, `matplotlib`, `seaborn`, `psycopg`
  - FastAPI, Uvicorn, Pydantic v2, Pytest, HTTPX (pada `ai-service/`)
  - React, Vite, Tailwind CSS, Express.js, `pg` (pada `frontend/` & `backend/`)

### 3. Pemeriksaan & Penanganan Ketidakseimbangan Kelas (*Class Imbalance*)
Distribusi kelas pada **Train Set** (`H = 3`, 3.904 baris) bersifat tidak seimbang (*imbalanced*):
- `Restock Priority`: **2.747 baris (70.36%)**
- `Need Attention`: **650 baris (16.65%)**
- `Safe`: **507 baris (12.99%)**

Penanganan yang diuji pada Validation Set:
- Pada **Random Forest**, digunakan `class_weight="balanced_subsample"` yang membantu menyeimbangkan *recall* kelas minoritas (`Need Attention` dan `Safe`).
- Pada **XGBoost**, dilakukan eksperimen perbandingan **tanpa bobot (`use_sample_weight=False`)** vs **`sample_weight` balanced (`use_sample_weight=True`)**:
  - Tanpa bobot: Val Macro F1 **`0.9654`**, Val Recall `Restock Priority` **`0.9934`**, Train-Val Gap **`-0.0002`**, Critical Miss **`0`**.
  - Balanced `sample_weight`: Val Macro F1 `0.9603`, Val Recall `Restock Priority` `0.9820`, Train Macro F1 `0.9846` (gap overfitting lebih besar).
- Karena konfigurasi tanpa bobot memberikan Val Macro F1, Recall kelas kritis `Restock Priority`, dan generalisasi yang lebih baik dengan 0 *critical miss*, konfigurasi tersebut dipilih untuk model produksi XGBoost.

### 4. Feature Engineering & Penyetelan Hyperparameter
- **Ablation Study Fitur (Validation Set XGBoost H=3):**
  - `base_7` (7 fitur dasar `v_item_features_live`): Val Macro F1 `0.9571`
  - `base_plus_plan_derived` (9 fitur: + `demand_spike_ratio`, `stock_buffer`): Val Macro F1 `0.9589`
  - `full_with_calendar` (17 fitur: + 5 fitur proyeksi historis bebas *leakage* dan 3 fitur kalender WIB `day_of_week`, `is_weekend`, `is_payday_window`): Val Macro F1 meningkat menjadi **`0.9654`** dan Val Log-Loss turun dari `0.0683` menjadi **`0.0643`**.
- **Hyperparameter Tuning & Regularisasi (XGBoost H=3):**
  - Tuning dua tahap pada Validation Set dengan `early_stopping_rounds=30` dan `random_state=20260313` menghasilkan konfigurasi terbaik: `max_depth=3`, `learning_rate=0.03`, `reg_lambda=5.0`, `min_child_weight=3`, `subsample=0.8`, `colsample_bytree=0.8`, `best_iteration=408`.
  - Regularisasi pohon dangkal (`max_depth=3`) dan penalti L2 (`reg_lambda=5.0`) menghilangkan *overfitting* (Train Macro F1 `0.9652` vs Val Macro F1 `0.9654`, gap `-0.0002`).

### 5. Perbandingan Model & Evaluasi pada Test Set (Holdout 840 Baris)

Seluruh model dievaluasi secara *apple-to-apple* pada **Test Set** yang sama (`2026-08-24` s.d. `2026-12-06`, 840 baris, 0 data training bocor). Laporan lengkap tersimpan di `ds_ml/reports/rf_metrics.json` dan `ds_ml/reports/xgb_metrics.json`.

| Model (`H = 3` Hari) | Set Fitur | Test Macro F1 | Test Weighted F1 | Test Accuracy | Recall `Restock Priority` | F1 `Need Attention` | Critical Miss (`Restock` -> `Safe`) | Log-Loss |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Baseline Rule v1** *(same-day)* | Rule statis | `0.4582` | `0.6031` | `57.86%` | `57.62%` | `0.0000` | `69` | - |
| **Baseline Linear Proj 7d** | Proyeksi 7d | `0.9181` | `0.9462` | `94.64%` | `97.58%` | `0.8193` | `0` | - |
| **Random Forest** *(terbaik)* | `base_plus_derived` (14 fitur) | `0.9189` | `0.9458` | `94.40%` | `94.98%` | `0.8278` | `0` | `0.1334` |
| **XGBoost (Model Produksi)** | `full_with_calendar` (17 fitur) | **`0.9273`** | **`0.9522`** | **`95.24%`** | **`97.21%`** | **`0.8400`** | **`0`** | **`0.1081`** |

**Alasan Pemilihan XGBoost H=3 sebagai Model Produksi:**
1. **Unggul di seluruh metrik utama dibanding Random Forest dan Baseline Rule v1:** Macro F1 naik jauh dari `0.4582` (rule v1) dan `0.9189` (Random Forest) menjadi **`0.9273`**, dengan **0 *Critical Miss*** (`Restock Priority` tidak pernah salah diprediksi sebagai `Safe`).
2. **Recall kelas kritis lebih tinggi (`97.21%` vs `94.98%` Random Forest):** Lebih andal menangkap risiko kehabisan stok sejak 3 hari sebelumnya.
3. **Kalibrasi probabilitas (`confidence`) lebih tajam:** Log-Loss lebih rendah (`0.1081` vs `0.1334`), dengan rata-rata confidence `0.9596` pada Test Set dan ukuran artefak model hanya **254 KB** (`ai-service/models/firaza_stock_risk_h3_xgboost.joblib`).
4. **Keterbatasan Model:** Model dilatih pada data simulasi 8 SKU Firaza; jika profil penjualan berubah drastis (misal promo musiman baru atau puluhan SKU baru dengan pola berbeda), model perlu dilatih ulang secara berkala menggunakan data transaksi riil.

---

## Ringkasan API Endpoint

### AI Service (`ai-service/`, port `8000`)
- `GET /health` : cek status model aktif (`XGBClassifier_H3`, `horizon_days: 3`, `feature_count: 17`)
- `POST /predict` : prediksi risiko stok batch (1 sampai 500 SKU) dari fitur `v_item_features_live`
- `POST /predict/single` : prediksi cepat untuk 1 SKU
- `GET /docs` : dokumentasi interaktif **Swagger / OpenAPI** siap dicoba langsung

### Backend Express (`backend/`, port `5000`)
- `GET /api/health` : status koneksi Neon PostgreSQL dan AI Service
- `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` : autentikasi admin
- `GET /api/dashboard/overview`, `GET /api/dashboard/stock-report` : ringkasan KPI & grafik bulanan
- `GET/POST/PUT/DELETE /api/items`, `GET /api/items/:id/priority-reason`, `GET/PUT /api/items/:id/packaging-mappings` : master barang & relasi kemasan
- `GET/POST/PUT/DELETE /api/movements` : transaksi *Stock-In* / *Stock-Out* (auto-refresh prediksi ML)
- `GET/POST/PUT/DELETE /api/opnames` : audit *Stock Opname* (auto-refresh prediksi ML)
- `GET /api/ai/status`, `POST /api/ai/predict/refresh`, `POST /api/ai/chat` : status AI, refresh prediksi massal ke `ai_predictions_log`, dan chatbot Agent Rara

---

## Tim Pengembang (A26-CS313)

| ID Peserta | Nama | Learning Path / Peran |
| :--- | :--- | :--- |
| `DS001B6Y0279` | Atiam Tio Wandi | Data Science Specialist *(+ Backup AE: ML Modeling & AI Service)* |
| `DS010B6Y1015` | Moh. Ihsan Anggara Putra | Data Science Specialist *(+ Backup AE: ML Modeling)* |
| `FS237B6Y0815` | Irpan Agun Triyadi | AI Full-Stack Developer *(+ Backup AE: Integrasi Backend & Agent Rara)* |
| `FS308B6Y0950` | M. Valin Hadi Putra | AI Full-Stack Developer *(+ Backup AE: Frontend & Deployment)* |

---

## Cara Menjalankan di Lokal

1. **Clone repositori & siapkan `.env`:**
   - Salin `.env.example` di root, `backend/.env.example`, dan `ai-service/.env.example` menjadi `.env`, lalu isi `DATABASE_URL` (PostgreSQL Neon), `AUTH_*`, dan `AI_SERVICE_URL=http://localhost:8000`.
2. **Setup Database Neon & Pipeline DS (`ds_ml/`):**
   ```powershell
   cd ds_ml
   uv sync
   uv run python src/check_neon.py --apply-schema
   uv run python src/seed_neon.py --reset
   uv run python src/verify_db.py
   ```
3. **Jalankan AI Service (`ai-service/`, port `8000`):**
   ```powershell
   cd ai-service
   uv sync --group dev
   uv run uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
   # Uji otomatis: uv run pytest -v
   # Swagger UI: http://localhost:8000/docs
   ```
4. **Jalankan Backend Express (`backend/`, port `5000`):**
   ```powershell
   cd backend
   npm install
   npm run dev
   ```
5. **Jalankan Frontend React (`frontend/`, port `5173`):**
   ```powershell
   cd frontend
   npm install
   npm run dev
   ```

---

## Aturan Kolaborasi Git

1. **`main`**: Branch utama untuk kode yang sudah stabil dan teruji.
2. **Branch Kerja**: Buat branch baru dari `main` sesuai cakupan kerja (`feat/<nama-fitur>`, `ds/<nama-tugas>`, `ai/<nama-fitur>`, `docs/<nama-dokumen>`).
3. **Pull Request (PR)**: Lakukan PR ke `main` setelah fitur selesai diuji di lokal.
4. **Keamanan Kredensial**: Jangan pernah mengunggah file `.env`, *API Key*, atau *connection string* database ke repositori.
