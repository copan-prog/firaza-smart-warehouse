"""Entrypoint FastAPI untuk Firaza AI Service (Prediksi Risiko Stok XGBoost H=3)."""

from __future__ import annotations

import os
from contextlib import asynccontextmanager
from datetime import date
from typing import Any

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware

from app.predictor import StockRiskPredictor
from app.schemas import (
    HealthResponse,
    ItemFeatureInput,
    PredictBatchRequest,
    PredictBatchResponse,
    PredictionResult,
)

load_dotenv()


def _parse_cors_origins() -> list[str]:
    raw = os.getenv("CORS_ORIGIN", "http://localhost:5000,http://localhost:5173")
    origins = [origin.strip() for origin in raw.split(",") if origin.strip()]
    return origins or ["*"]


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Muat model `.joblib` sekali saat server FastAPI startup."""
    app.state.predictor = StockRiskPredictor()
    yield
    app.state.predictor = None


app = FastAPI(
    title="Firaza AI Stock-Risk Service",
    description=(
        "REST API Machine Learning berbasis FastAPI + XGBoost (Horizon H=3 hari) "
        "untuk memprediksi status risiko stok SKU Firaza (`Safe`, `Need Attention`, `Restock Priority`). "
        "Kompatibel langsung dengan view PostgreSQL `v_item_features_live` dan tabel `ai_predictions_log`."
    ),
    version="1.0.0",
    lifespan=lifespan,
    docs_url="/docs",
    redoc_url="/redoc",
)

cors_origins = _parse_cors_origins()
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials="*" not in cors_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _get_predictor() -> StockRiskPredictor:
    predictor: StockRiskPredictor | None = getattr(app.state, "predictor", None)
    if predictor is None:
        raise HTTPException(status_code=503, detail="Model ML belum siap dimuat.")
    return predictor


@app.get("/", tags=["Info"])
def root() -> dict[str, Any]:
    """Informasi ringkas layanan dan tautan dokumentasi Swagger/OpenAPI."""
    return {
        "service": "Firaza AI Stock-Risk Service",
        "team_id": "A26-CS313",
        "version": app.version,
        "docs": "/docs",
        "redoc": "/redoc",
        "health": "/health",
        "endpoints": {
            "batch_predict": "POST /predict",
            "single_predict": "POST /predict/single",
        },
    }


@app.get("/health", response_model=HealthResponse, tags=["Health"])
def health() -> HealthResponse:
    """Cek kesiapan layanan AI dan metadata artefak model XGBoost yang aktif."""
    predictor: StockRiskPredictor | None = getattr(app.state, "predictor", None)
    if predictor is None:
        return HealthResponse(
            status="degraded",
            service="firaza-ai-service",
            model_loaded=False,
        )

    return HealthResponse(
        status="ok",
        service="firaza-ai-service",
        model_loaded=True,
        model_name=predictor.model_name,
        horizon_days=predictor.horizon_days,
        feature_set=predictor.feature_set,
        feature_count=len(predictor.feature_cols),
        model_path=predictor.model_path.name,
        test_metrics=predictor.test_metrics,
    )


@app.post("/predict", response_model=PredictBatchResponse, tags=["Prediction"])
def predict_batch(payload: PredictBatchRequest) -> PredictBatchResponse:
    """Prediksi risiko stok H=3 hari secara batch untuk 1..500 SKU dari `v_item_features_live`."""
    predictor = _get_predictor()
    try:
        return predictor.predict_batch(
            items=payload.items,
            reference_date=payload.reference_date,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/predict/single", response_model=PredictionResult, tags=["Prediction"])
def predict_single(
    item: ItemFeatureInput,
    reference_date: date | None = Query(
        default=None,
        description="Tanggal referensi fitur kalender (YYYY-MM-DD, WIB). Opsional.",
    ),
) -> PredictionResult:
    """Prediksi risiko stok H=3 hari untuk satu SKU."""
    predictor = _get_predictor()
    try:
        batch = predictor.predict_batch(items=[item], reference_date=reference_date)
        return batch.predictions[0]
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
