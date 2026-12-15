# Smart Warehouse & Inventory Management — Firaza

Capstone Project **Asah 2026** (led by Dicoding supported by GoTo)  
**ID Tim:** `A26-CS313`  
**Mitra UMKM:** Firaza (Retail Hampers & Personalized Gifts)

---

## Ringkasan Proyek
Prototipe aplikasi web *Smart Warehouse & Inventory Management* untuk membantu pemilik dan staf operasional Firaza memantau stok barang jadi (handuk, sajadah) dan bahan kemasan (kotak, pita, material kemasan) secara terpusat. Sistem ini mengintegrasikan pencatatan mutasi stok (*stock-in*, *stock-out*, *stock opname*), analitik indikator bisnis, klasifikasi prioritas *restock* berbasis Machine Learning (*Safe*, *Need Attention*, *Restock Priority*), serta ringkasan kondisi *inventory* berbasis Generative AI.

---

## Tech Stack
- **Frontend:** React.js + Tailwind CSS
- **Backend:** Node.js (Express.js)
- **Database:** PostgreSQL Cloud (Neon / Supabase)
- **AI & ML Service (Backup AE):** Python (FastAPI / Flask, Scikit-learn, Gemini / OpenAI API)
- **Data Science:** Python (`uv`, Pandas, NumPy, Matplotlib / Seaborn, Jupyter)

---

## Struktur Repositori (Monorepo)
```text
firaza-smart-warehouse/
├── frontend/          # Aplikasi web antarmuka pengguna (React.js + Tailwind CSS) [FS]
├── backend/           # REST API CRUD, manajemen stok, & integrasi layanan (Express.js) [FS]
├── ai-service/        # REST Inference API model klasifikasi & ringkasan Gen-AI (FastAPI/Flask) [FS/Backup AE]
├── database/          # Skema DDL PostgreSQL Neon (5 tabel, trigger, 2 view) & skrip verifikasi [DS]
├── data/              # Dataset simulasi 2 tahun (raw, processed siap Neon, & laporan wrangling) [DS]
├── ds_ml/             # Notebook wrangling/EDA/modeling & pipeline Python (uv) [DS]
├── docs/              # Pertanyaan Bisnis, Data Dictionary, Asumsi & Sumber Data, API Contract, QA Log
├── .env.example       # Template aman konfigurasi PostgreSQL Neon (JANGAN commit .env)
├── .gitignore
└── README.md
```

---

## Tim Pengembang (A26-CS313)
| ID Peserta | Nama | Learning Path / Peran |
| :--- | :--- | :--- |
| `DS001B6Y0279` | Atiam Tio Wandi | Data Science Specialist *(+ Backup AE: ML Modeling)* |
| `DS010B6Y1015` | Moh. Ihsan Anggara Putra | Data Science Specialist *(+ Backup AE: ML Modeling)* |
| `FS237B6Y0815` | Irpan Agun Triyadi | AI Full-Stack Developer *(+ Backup AE: Inference API & Gen-AI)* |
| `FS308B6Y0950` | M. Valin Hadi Putra | AI Full-Stack Developer *(+ Backup AE: Inference API & Gen-AI)* |

---

## Cara Menjalankan di Lokal (Setup Awal)
1. **Clone repositori:** `git clone <url-repository-github>` lalu masuk ke folder proyek.
2. **Siapkan environment variable:** Salin `.env.example` menjadi `.env` di root (untuk skrip DB/DS) maupun di masing-masing folder layanan (`backend/`, `ai-service/`) dan isi konfigurasi lokal/cloud (`DATABASE_URL`, `TZ=Asia/Jakarta`).
3. **Setup Database PostgreSQL Cloud (Neon) & Data Science (`database/`, `data/`, `ds_ml/`):**
   ```powershell
   cd ds_ml
   uv sync
   # 1) Terapkan DDL 5 tabel + 2 view & tes koneksi Neon
   uv run python src/check_neon.py --apply-schema
   # 2) (Opsional) Generate ulang data simulasi 730 hari & jalankan wrangling
   uv run python src/generate_simulation.py
   uv run python src/wrangling_clean.py
   # 3) Cek & seed data bersih ke Neon + jalankan uji integritas
   uv run python src/seed_neon.py --dry-run
   uv run python src/seed_neon.py --reset
   uv run python src/verify_db.py
   ```
   - Skema SQL lengkap tersedia di `database/schema.sql`, kueri verifikasi di `database/verify_schema.sql`, dataset bersih (`15.770` mutasi / 2 tahun) di `data/processed/`, dan laporan kualitas di `data/reports/WRANGLING_REPORT.md`.
   - Notebook wrangling lengkap tersedia di `ds_ml/notebooks/01_data_wrangling_firaza.ipynb`.
   - Rincian kamus data, asumsi data simulasi 2 tahun, dan pertanyaan bisnis tersedia di `docs/DATA_DICTIONARY.md`, `docs/DATA_ASSUMPTIONS_AND_SOURCES.md`, dan `docs/Pertanyaan_Bisnis_Firaza_A26-CS313.xlsx`.
4. **Instal dependensi & jalankan per layanan aplikasi (FS):**
   - **Frontend (`frontend/`):** `npm install` lalu `npm run dev`
   - **Backend (`backend/`):** `npm install` lalu `npm run dev`
   - **AI Service (`ai-service/`):** aktifkan *virtual environment*, `pip install -r requirements.txt`, lalu jalankan server API.

---

## Aturan Kolaborasi Git
1. **`main`**: *Branch* utama untuk kode yang sudah stabil dan teruji. Dilarang *push* langsung ke `main`.
2. **Branch Kerja**: Buat *branch* baru dari `main` sesuai cakupan kerja:
   - `feat/<nama-fitur>` untuk pengembangan Frontend/Backend (contoh: `feat/master-items-crud`)
   - `ds/<nama-tugas>` untuk skema database, EDA, & *modeling* (contoh: `ds/sql-schema-seeding`)
   - `ai/<nama-fitur>` untuk *inference API* & Gen-AI (contoh: `ai/fastapi-predict`)
   - `docs/<nama-dokumen>` untuk pembaruan dokumentasi
3. **Pull Request (PR)**: Lakukan PR ke `main` setelah fitur selesai diuji di lokal.
4. **Keamanan Kredensial**: Jangan pernah mengunggah file `.env`, *API Key*, atau *connection string* database ke repositori.
