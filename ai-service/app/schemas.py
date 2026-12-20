"""Skema Pydantic v2 untuk kontrak request & response FastAPI Firaza AI Service.

Selaras dengan PostgreSQL view `v_item_features_live` (input) dan constraint
tabel `ai_predictions_log` (output) pada `database/schema.sql`.
"""

from __future__ import annotations

from datetime import date
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

PredictedStatus = Literal["Safe", "Need Attention", "Restock Priority"]
ConfidenceLevel = Literal["High", "Moderate"]
SummarySource = Literal[
    "gemini_api",
    "openai_api",
    "fallback_rule_sql",
    "fallback_after_api_error",
    "seed_initial",
]


class ItemFeatureInput(BaseModel):
    """Satu baris fitur live SKU dari view `v_item_features_live`."""

    model_config = ConfigDict(
        json_schema_extra={
            "example": {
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
                "is_packaging": 0,
            }
        }
    )

    item_id: int | None = Field(default=None, ge=1, description="ID item dari tabel `items` (opsional).")
    sku: str = Field(..., min_length=1, max_length=64, description="Kode unik SKU, misal `BJ-003` atau `BK-001`.")
    name: str | None = Field(default=None, max_length=150, description="Nama item untuk teks alasan & rekomendasi.")
    category: str | None = Field(
        default=None,
        max_length=64,
        description="Kategori item (`Barang Jadi` atau `Bahan Kemasan`).",
    )
    unit: str = Field(default="pcs", max_length=32, description="Satuan stok (default: `pcs`).")
    current_stock: int = Field(..., ge=0, description="Stok aktual gudang saat ini (>= 0).")
    min_stock: int = Field(..., ge=0, description="Batas minimum stok (>= 0).")
    pct_of_min_stock: float | None = Field(
        default=None,
        ge=0.0,
        description="Persentase stok terhadap min_stock. Jika kosong, dihitung otomatis.",
    )
    avg_daily_out_7d: float = Field(..., ge=0.0, description="Rata-rata Stock-Out harian 7 hari terakhir (>= 0).")
    avg_daily_out_30d: float = Field(..., ge=0.0, description="Rata-rata Stock-Out harian 30 hari terakhir (>= 0).")
    days_of_supply: float | None = Field(
        default=None,
        ge=0.0,
        description="Estimasi hari habis berbasis laju 30 hari. Jika kosong, dihitung otomatis.",
    )
    is_packaging: bool | int | None = Field(
        default=None,
        description="Flag bahan kemasan (1/True jika Bahan Kemasan, 0/False jika Barang Jadi). Jika kosong, diturunkan dari `category`.",
    )


class PredictBatchRequest(BaseModel):
    """Payload batch prediksi risiko stok untuk satu atau banyak SKU."""

    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "reference_date": "2026-12-09",
                "items": [
                    {
                        "item_id": 1,
                        "sku": "BJ-001",
                        "name": "Handuk Bordir",
                        "category": "Barang Jadi",
                        "unit": "pcs",
                        "current_stock": 84,
                        "min_stock": 30,
                        "pct_of_min_stock": 280.0,
                        "avg_daily_out_7d": 4.14,
                        "avg_daily_out_30d": 4.0,
                        "days_of_supply": 21.0,
                        "is_packaging": 0,
                    },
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
                        "is_packaging": 0,
                    },
                    {
                        "item_id": 5,
                        "sku": "BK-003",
                        "name": "Paper Bag",
                        "category": "Bahan Kemasan",
                        "unit": "pcs",
                        "current_stock": 28,
                        "min_stock": 25,
                        "pct_of_min_stock": 112.0,
                        "avg_daily_out_7d": 5.14,
                        "avg_daily_out_30d": 4.5,
                        "days_of_supply": 6.2,
                        "is_packaging": 1,
                    },
                ],
            }
        }
    )

    items: list[ItemFeatureInput] = Field(
        ...,
        min_length=1,
        max_length=500,
        description="Daftar item live dari `v_item_features_live` (minimal 1, maksimal 500 SKU).",
    )
    reference_date: date | None = Field(
        default=None,
        description="Tanggal referensi fitur kalender (YYYY-MM-DD, WIB). Default: tanggal hari ini WIB.",
    )


class PredictionResult(BaseModel):
    """Hasil prediksi satu SKU yang siap disimpan ke tabel `ai_predictions_log`."""

    item_id: int | None = None
    sku: str
    name: str | None = None
    category: str | None = None
    predicted_status: PredictedStatus
    confidence: float = Field(..., ge=0.0, le=1.0)
    confidence_level: ConfidenceLevel
    horizon_days: int = Field(..., ge=1)
    model_name: str
    summary_source: SummarySource
    avg_daily_out_7d: float = Field(..., ge=0.0)
    avg_daily_out_30d: float = Field(..., ge=0.0)
    days_of_supply: float = Field(..., ge=0.0)
    pct_of_min_stock: float = Field(..., ge=0.0)
    est_projected_stock_7d_h: float
    est_projected_pct_7d_h: float
    class_probabilities: dict[str, float]
    reason_text: str = Field(..., min_length=1)
    recommendation_text: str = Field(..., min_length=1)


class PredictionSummary(BaseModel):
    """Ringkasan jumlah SKU per kategori status hasil batch prediksi."""

    restock_priority_count: int
    need_attention_count: int
    safe_count: int


class PredictBatchResponse(BaseModel):
    """Response JSON endpoint `POST /predict`."""

    model_name: str
    horizon_days: int
    reference_date: date
    generated_at_wib: str
    count: int
    summary: PredictionSummary
    predictions: list[PredictionResult]


class HealthResponse(BaseModel):
    """Response JSON endpoint `GET /health`."""

    status: Literal["ok", "degraded"]
    service: str
    model_loaded: bool
    model_name: str | None = None
    horizon_days: int | None = None
    feature_set: str | None = None
    feature_count: int | None = None
    model_path: str | None = None
    test_metrics: dict[str, Any] | None = None
