# Rencana Pemodelan Machine Learning Prediktif (`H=3` & `H=7` Hari) — Firaza (`A26-CS313`)

Dokumen ini disusun sebagai bahan diskusi internal tim **Data Science + Backup AE (ML Modeling)** (**Atiam Tio Wandi** & **Moh. Ihsan Anggara Putra**) sebelum implementasi *feature engineering*, pelatihan model, dan *handoff* artefak model ke layanan *Inference API* bersama tim Full-Stack (**Irpan Agun Triyadi** & **M. Valin Hadi Putra**).

---

## 1. Latar Belakang & Alasan Pendekatan Baru

### 1.1 Keterbatasan Pendekatan `v1` (*Same-Day Classification*)
Pada rancangan awal `v1` di `docs/DATA_DICTIONARY.md`, label target (`Safe`, `Need Attention`, `Restock Priority`) dihitung dari ambang batas hari yang sama (`pct_of_min_stock` dan `days_of_supply`) yang juga menjadi kolom fitur input `X`. Akibatnya:
- Model ML hanya mempelajari ulang aturan deterministik *if-else* pada hari yang sama.
- Model tidak benar-benar melakukan peramalan risiko stok ke depan ketika terjadi lonjakan permintaan mendadak (akhir pekan, periode gajian/promo, atau *bulk order* WhatsApp).

### 1.2 Solusi yang Dipilih: Klasifikasi Risiko Prediktif Ke Depan (`H=3` & `H=7` Hari)
Model diubah tugasnya dari **"menilai kondisi hari ini"** menjadi **"memprediksi risiko stok ke depan"**:
> *"Berdasarkan kondisi stok saat ini (`t`) dan riwayat pergerakan `7` & `30` hari terakhir (`<= t`), apakah stok yang ada cukup menanggung permintaan **`H` hari ke depan** (`t+1` s.d. `t+H`) sebelum menembus batas aman?"*

Mengapa mengevaluasi **dua horizon sekaligus (`H=3` dan `H=7`)**?
- **`H = 3` hari (*Short-Term Urgent Warning*)**: Menangkap risiko kehabisan mendadak jangka pendek (misalnya akibat lonjakan akhir pekan atau pesanan besar WhatsApp) sehingga staf segera bertindak.
- **`H = 7` hari (*Weekly Procurement Planning*)**: Menangkap kebutuhan pengadaan mingguan agar pemilik Firaza sempat memesan ulang ke *supplier* sebelum stok barang jadi maupun bahan kemasan (*box*, *pita*, *paper bag*) habis.
- Dengan membandingkan performa keduanya dalam eksperimen yang sama, tim DS bisa melihat *trade-off* akurasi dan memilih horizon terbaik (atau menyediakan keduanya) secara berbasis data.

### 1.3 Kepatuhan Rubrik Capstone ASAH 2026
- **Custom ML Model (`TS-M08`)**: Dibangun penuh oleh tim dari data DS sendiri (tanpa AutoML, model *pretrained* siap pakai, atau menggantikan klasifikasi dengan LLM).
- **Komparasi Terukur (`TS-M12`)**: Membandingkan **minimal 2 model ML (`Random Forest` vs `XGBoost`)** melawan **Baseline sederhana** pada *time-aware test set* yang sama menggunakan **Macro F1-score**.
- **Kompatibel Kontrak SQL & API**: Tidak mengubah struktur 5 tabel inti di `database/schema.sql` (`v_item_features_live` & `ai_predictions_log`).

---

## 2. Desain Dataset Snapshot & Pencegahan *Data Leakage*

### 2.1 Sumber Data & Ukuran Snapshot (Dataset 2 Tahun / `730` Hari)
Mengacu pada `data/processed/` hasil *wrangling* terbaru (`2024-12-10` s.d. `2026-12-09`, `8` SKU, `15.770` mutasi bersih, `26` catatan *opname*):
- **Warm-up window (`29` hari pertama)**: Dilewati agar setiap baris snapshot punya histori `30` hari penuh (`avg_daily_out_30d`) tanpa bias *cold-start*.
- **Tail guard (`H` hari terakhir)**: Dilewati saat pembuatan dataset latih/uji karena membutuhkan histori permintaan nyata `[t+1 .. t+H]`.
- **Total baris snapshot harian tersedia**:
  - Dataset **`H = 3`**: `730 - 29 - 3 = 698` hari × `8` SKU = **`5.584` baris**
  - Dataset **`H = 7`**: `730 - 29 - 7 = 694` hari × `8` SKU = **`5.552` baris**

### 2.2 Fitur Input `X(t)` (Dihitung Murni dari Histori `<= t`)
1. **7 Fitur Inti (Selaras dengan `v_item_features_live` di PostgreSQL Neon)**:
   - `current_stock`: saldo stok pada akhir tanggal `t`
   - `min_stock`: batas minimum aman SKU (`items.min_stock`)
   - `pct_of_min_stock`: `(current_stock / min_stock) * 100`
   - `avg_daily_out_7d`: rata-rata `Stock-Out` harian `7` hari terakhir `[t-6 .. t]`
   - `avg_daily_out_30d`: rata-rata `Stock-Out` harian `30` hari terakhir `[t-29 .. t]`
   - `days_of_supply`: `current_stock / avg_daily_out_30d` (`99.0` jika `avg_daily_out_30d == 0`)
   - `is_packaging`: `1` jika `Bahan Kemasan`, `0` jika `Barang Jadi`
2. **Fitur Turunan Prediktif (Dihitung di Python/Backend tanpa mengubah tabel DB)**:
   - `demand_spike_ratio = avg_daily_out_7d / max(avg_daily_out_30d, 0.01)` — mendeteksi akselerasi penjualan jangka pendek vs rata-rata bulanan.
   - `stock_buffer = current_stock - min_stock` — selisih unit di atas/bawah batas aman.
   - Fitur kalender pada tanggal `t` (*diuji kontribusinya via eksperimen ablasi*): `day_of_week`, `is_weekend`, dan `is_payday_window` (periode tanggal 25–27).

### 2.3 Pembentukan Label Target `y(t)` untuk Horizon `H` (`H=3` & `H=7`)
Di data historis, generator otomatis menambahkan `Stock-In` dari *supplier* ketika stok turun. Jika label melihat saldo mentah di hari `t+H`, item yang sebenarnya kritis bisa terlihat `Safe` hanya karena keburu datang PO *supplier*.

Untuk menghindari bias jadwal PO (*label noise*), label dihitung dari **proyeksi ketahanan stok terhadap total permintaan keluar aktual selama `H` hari ke depan**:

$$\text{future\_out}_H(t) = \sum_{d = t+1}^{t+H} \text{Stock-Out}(d)$$
$$\text{projected\_stock}_H(t) = \text{current\_stock}(t) - \text{future\_out}_H(t)$$
$$\text{projected\_pct}_H(t) = \frac{\text{projected\_stock}_H(t)}{\max(\text{min\_stock}, 1)} \times 100$$

Aturan pelabelan 3 kelas:
- **`Restock Priority`**: `projected_stock_H <= 0` **OR** `projected_pct_H < 100.0`
- **`Need Attention`**: bukan `Restock Priority`, **DAN** `projected_pct_H <= 125.0`
- **`Safe`**: `projected_pct_H > 125.0`

> **Aturan Keras Anti-Leakage**: `future_out_H` dan `projected_stock_H` **hanya** digunakan untuk membentuk target `y(t)` saat *offline training/evaluation*, dan **dilarang keras** masuk ke kolom fitur `X(t)`.

### 2.4 Strategi Pemisahan Data (*Time-Aware Split*)
Data dipisah secara kronologis ketat (*tanpa random shuffle*) untuk menyimulasikan kondisi nyata:
- **Train Set (~70%)**: Blok waktu paling awal (~`488` hari pertama)
- **Validation Set (~15%)**: Blok waktu menengah (~`104` hari berikutnya — untuk *hyperparameter tuning* & *early stopping* XGBoost)
- **Test Set (~15%)**: Blok waktu paling baru (~`102–106` hari terakhir — dikunci khusus untuk evaluasi akhir `Baseline vs Random Forest vs XGBoost`)

---

## 3. Rancangan 2 Model ML + Baseline Pembanding

### 3.1 Baseline Sederhana (*Rule-Based Benchmark*)
- **Logika**: Memprediksi risiko masa depan hanya menggunakan aturan status hari ini (`assign_priority_label` pada fitur hari `t`), tanpa model ML dan tanpa memproyeksikan tren percepatan `7` hari / kalender.
- **Tujuan**: Membuktikan secara terukur bahwa model ML benar-benar memberi nilai tambah deteksi dini dibanding aturan ambang statis biasa.

### 3.2 Model 1: `RandomForestClassifier` (`scikit-learn`)
- **Alasan Pemilihan**:
  - Metode *bagging* yang tahan terhadap *outlier* harian (seperti pesanan *bulk* WhatsApp `4–10` pcs) dan relatif tahan *overfitting* meski jumlah SKU unik hanya `8`.
  - Bekerja alami dengan aturan ambang (*threshold splits*) dan menyediakan `feature_importances_` serta `predict_proba()`.
- **Konfigurasi & Tuning Awal**:
  - Penanganan ketidakseimbangan kelas: uji `class_weight="balanced_subsample"` vs `None`.
  - Ruang tuning: `n_estimators` (`200–400`), `max_depth` (`6, 8, 12, None`), `min_samples_leaf` (`2, 5, 10`).

### 3.3 Model 2: `XGBClassifier` (`xgboost`)
- **Alasan Pemilihan**:
  - Metode *gradient boosting* bertahap yang unggul menangkap batas keputusan non-linear dan interaksi antarfitur (`demand_spike_ratio` × `days_of_supply` × `stock_buffer`) terutama pada kelas perbatasan `Need Attention`.
- **Konfigurasi & Guardrail *Overfitting***:
  - Penanganan ketidakseimbangan kelas: `sample_weight` seimbang via `sklearn.utils.class_weight.compute_sample_weight("balanced", y_train)`.
  - Regularisasi ketat agar tidak menghafal pola simulasi 8 SKU: `max_depth` (`3–5`), `learning_rate` (`0.03–0.1`), `subsample` (`0.8`), `colsample_bytree` (`0.8`), `reg_lambda` (`1.0–5.0`), dan *early stopping* pada *Validation Set*.

### 3.4 Metrik Evaluasi yang Digunakan
1. **Metrik Utama**: **Macro F1-score** (memberi bobot setara bagi ketiga kelas agar kelas minoritas tetap terukur adil).
2. **Metrik Kritis Gudang**: **Recall kelas `Restock Priority`** (meminimalkan *False Negative* — jangan sampai item yang akan habis dalam 3–7 hari malah diprediksi `Safe`).
3. **Audit Tambahan**: *Confusion Matrix*, perbandingan dampak *feature engineering* (`7` fitur dasar vs `+ fitur turunan & kalender`), serta kalibrasi probabilitas `predict_proba` untuk kolom `confidence` di `ai_predictions_log`.

---

## 4. Tahapan Eksekusi & Rencana Kerja Kelompok DS

| Tahap | Fokus Pekerjaan | Output Target | PIC Usulan |
| :--- | :--- | :--- | :--- |
| **Langkah 1** | Tambah `scikit-learn`, `xgboost`, `joblib` ke `ds_ml/pyproject.toml` (`uv add`) & pastikan data 2 tahun terbaru sudah ter-*seed* di Neon | Environment siap & Neon sinkron | DS 1 (`Tio`) |
| **Langkah 2** | Bangun modul `feature_engineering.py` untuk snapshot `H=3` & `H=7` + cek distribusi kelas & validasi nol *leakage* | Dataset snapshot `H=3` & `H=7` + statistik distribusi kelas | DS 1 (`Tio`) & DS 2 (`Ihsan`) |
| **Langkah 3** | Jalankan notebook/skrip eksperimen `Baseline` vs `Random Forest` vs `XGBoost` untuk kedua horizon (`H=3` dan `H=7`) + ablasi fitur | Tabel perbandingan metrik Macro F1, Recall `Restock Priority`, & *feature importance* | DS 1 (`Tio`) & DS 2 (`Ihsan`) |
| **Langkah 4** | Evaluasi hasil bersama & kunci keputusan: horizon mana yang menjadi model utama produksi dan simpan pipeline terbaik (`.joblib`) | Model final `.joblib` + unggah ke Google Drive ASAH | DS 1 & DS 2 |
| **Langkah 5** | Sinkronisasi *input/output* dengan tim FS (`Irpan` & `Valin`) untuk endpoint `/predict` FastAPI & tulis ringkasan ke `README.md` + `Project Brief` | Integrasi end-to-end & dokumentasi siap dikumpulkan (`<= 20 Des`) | Seluruh Tim |

---

## 5. Poin Keputusan untuk Didiskusikan Bersama Tim DS (`Tio` & `Ihsan`) & FS

1. **Pilihan Output di UI Web (Saat Diskusi dengan FS)**:
   Karena tabel `ai_predictions_log` menyimpan 1 `predicted_status` per item per batch analisis, jika kedua model (`H=3` dan `H=7`) sama-sama bagus:
   - Apakah kita pilih **1 horizon paling optimal** sebagai model utama di endpoint `/predict` (misal **`H=7` hari** untuk perencanaan pengadaan, atau **`H=3` hari** untuk peringatan cepat),
   - **Atau** tetap menguji keduanya di eksperimen DS, lalu memilih pemenang dengan Macro F1 & bisnis terbaik untuk di-*deploy* agar UI Dashboard tetap sederhana bagi staf Firaza?
2. **Penggunaan Fitur Kalender saat *Live Inference***:
   Apakah `day_of_week` / `is_payday_window` meningkatkan Macro F1 secara signifikan pada *test set*? Jika iya, pastikan API `/predict` otomatis mengambil tanggal hari WIB saat *inference* (sehingga tim FS tidak perlu mengubah payload JSON yang dikirim dari Express).
3. **Pembagian Kerja Paralel Minggu 4 (`11–20 Des`)**:
   - Penyelesaian sisa `# TODO` EDA (`PB-02` s.d. `PB-05`) di `ds_ml/notebooks/02_eda_bisnis_firaza.ipynb` vs pengerjaan *feature engineering* & *training* `Random Forest` vs `XGBoost` agar target *integration & QA* (`15–19 Des`) terkejar tepat waktu.
