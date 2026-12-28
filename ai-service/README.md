# Firaza AI Service (`ai-service/`)

REST API Machine Learning berbasis **FastAPI + XGBoost (`XGBClassifier_H3`, Horizon $H = 3$ hari)** untuk memprediksi risiko stok SKU Firaza (`Safe`, `Need Attention`, `Restock Priority`).

Layanan ini didesain *standalone* agar bisa dijalankan lokal di `http://localhost:8000` (sesuai `AI_SERVICE_URL` di `backend/.env.example`) maupun di-deploy ke **Render / Railway / Hugging Face Spaces** secara independen.

## Fitur Utama
- **100% Paritas Fitur dengan Pipeline DS:** Menghitung otomatis seluruh **17 fitur** (`7` fitur inti `v_item_features_live` + `2` turunan + `5` proyeksi historis + `3` kalender WIB) dengan rumus identik `ds_ml/src/feature_engineering.py`.
- **Kompatibel Langsung dengan PostgreSQL `ai_predictions_log`:** Menghasilkan `predicted_status`, `confidence` (`0..1`), `model_name`, `summary_source`, `reason_text`, dan `recommendation_text` non-kosong.
- **Dokumentasi Interaktif Otomatis (OpenAPI / Swagger):** Tersedia langsung di `/docs` dan `/redoc`.

## Endpoint

| Method | Path | Fungsi |
| :--- | :--- | :--- |
| `GET` | `/` | Info layanan & daftar endpoint |
| `GET` | `/health` | Cek status model aktif, `model_name`, `horizon_days`, dan metrik evaluasi |
| `POST` | `/predict` | Prediksi batch 1–500 SKU dari view `v_item_features_live` |
| `POST` | `/predict/single` | Prediksi cepat untuk 1 SKU |
| `GET` | `/docs` | Swagger UI interaktif |

## Cara Menjalankan Secara Lokal

### Opsi 1: Menggunakan `uv` (Direkomendasikan)

```powershell
cd ai-service
uv sync --group dev
uv run uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

### Opsi 2: Menggunakan `venv` + `pip`

```powershell
cd ai-service
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

Setelah berjalan, buka Swagger UI di:
- **Swagger Docs:** `http://localhost:8000/docs`
- **Health Check:** `http://localhost:8000/health`

## Contoh Request `POST /predict`

```json
{
  "reference_date": "2026-12-09",
  "items": [
    {
      "item_id": 6,
      "sku": "BJ-003",
      "name": "Kartu Ucapan",
      "category": "Barang Jadi",
      "unit": "pcs",
      "current_stock": 55,
      "min_stock": 50,
      "pct_of_min_stock": 110.0,
      "avg_daily_out_7d": 9.43,
      "avg_daily_out_30d": 8.0,
      "days_of_supply": 6.9,
      "is_packaging": 0
    }
  ]
}
```

## Menjalankan Automated Test (`pytest`)

```powershell
cd ai-service
uv run pytest -v
```

## Konfigurasi Deploy Cloud (Render — Free Tier)
- **Root Directory:** `ai-service`
- **Build Command:** `pip install -r requirements.txt`
- **Start Command:** `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
- **Health Check Path:** `/health`
- **Environment Variables:**
  - `CORS_ORIGIN=https://<url-backend-atau-frontend>`
  - `TZ=Asia/Jakarta`
