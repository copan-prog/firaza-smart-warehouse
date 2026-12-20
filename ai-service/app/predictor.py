"""Loader model `.joblib` dan engine inferensi risiko stok XGBoost H=3 Firaza."""

from __future__ import annotations

import math
import os
from datetime import date, datetime
from pathlib import Path
from typing import Any, Sequence

import joblib
import numpy as np

from app.features import build_feature_dataframe, now_wib
from app.schemas import (
    ItemFeatureInput,
    PredictBatchResponse,
    PredictionResult,
    PredictionSummary,
)

SERVICE_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_MODEL_FILENAME = "firaza_stock_risk_h3_xgboost.joblib"


def resolve_model_path(explicit_path: str | Path | None = None) -> Path:
    """Cari file artefak `.joblib` secara berurutan: argumen -> env -> lokal -> `../ds_ml/models/`."""
    raw_candidate = explicit_path or os.getenv("MODEL_PATH")
    candidates: list[Path] = []

    if raw_candidate:
        p = Path(raw_candidate)
        candidates.append(p if p.is_absolute() else (SERVICE_ROOT / p))

    candidates.append(SERVICE_ROOT / "models" / DEFAULT_MODEL_FILENAME)
    candidates.append(SERVICE_ROOT.parent / "ds_ml" / "models" / DEFAULT_MODEL_FILENAME)

    for candidate in candidates:
        if candidate.is_file():
            return candidate.resolve()

    searched = ", ".join(str(c) for c in candidates)
    raise FileNotFoundError(
        f"File model '{DEFAULT_MODEL_FILENAME}' tidak ditemukan. Lokasi yang diperiksa: {searched}"
    )


def _format_num(value: float) -> str:
    """Format angka ringkas berbahasa Indonesia agar enak dibaca di UI."""
    if float(value).is_integer():
        return str(int(value))
    return f"{value:.1f}".rstrip("0").rstrip(".")


def _build_reason_and_recommendation(
    *,
    sku: str,
    name: str | None,
    unit: str,
    is_packaging: int,
    current_stock: int,
    min_stock: int,
    pct_of_min_stock: float,
    avg_daily_out_7d: float,
    avg_daily_out_30d: float,
    days_of_supply: float,
    est_projected_stock_7d_h: float,
    est_projected_pct_7d_h: float,
    est_projected_stock_30d_h: float,
    est_projected_pct_30d_h: float,
    predicted_status: str,
    horizon_days: int,
) -> tuple[str, str]:
    """Susun `reason_text` & `recommendation_text` non-kosong yang patuh constraint DB."""
    label_item = f"{name} ({sku})" if name else sku
    use_30d = avg_daily_out_7d <= 0.0 and avg_daily_out_30d > 0.0
    active_rate = avg_daily_out_30d if use_30d else avg_daily_out_7d
    rate_window = "30 hari" if use_30d else "7 hari"
    proj_stock = est_projected_stock_30d_h if use_30d else est_projected_stock_7d_h
    proj_pct = est_projected_pct_30d_h if use_30d else est_projected_pct_7d_h

    proj_stock_txt = _format_num(proj_stock)
    proj_pct_txt = _format_num(proj_pct)
    rate_txt = _format_num(active_rate)
    pct_txt = _format_num(pct_of_min_stock)
    dos_txt = _format_num(days_of_supply)

    if predicted_status == "Restock Priority":
        if current_stock == 0:
            reason = (
                f"Stok {label_item} sudah habis (0/{min_stock} {unit}) dengan laju keluar {rate_window} "
                f"{rate_txt} {unit}/hari."
            )
        elif current_stock < min_stock:
            reason = (
                f"Stok {label_item} ({current_stock}/{min_stock} {unit}, {pct_txt}% min) sudah di bawah "
                f"batas minimum dengan laju keluar {rate_window} {rate_txt} {unit}/hari (estimasi habis {dos_txt} hari)."
            )
        else:
            reason = (
                f"Stok {label_item} saat ini {current_stock}/{min_stock} {unit} ({pct_txt}% min), namun dengan "
                f"laju keluar {rate_window} {rate_txt} {unit}/hari diproyeksikan turun ke {proj_stock_txt} {unit} "
                f"({proj_pct_txt}% min) dalam {horizon_days} hari ke depan."
            )

        target_stock = max(int(math.ceil(min_stock * 1.5)), int(math.ceil(min_stock + active_rate * 7)))
        suggested_qty = max(1, target_stock - current_stock)
        pkg_note = (
            " Prioritaskan karena bahan kemasan berisiko memicu bottleneck pengiriman hampers."
            if is_packaging == 1
            else ""
        )
        recommendation = (
            f"Segera lakukan restock minimal {suggested_qty} {unit} untuk menjaga buffer 7 hari ke depan.{pkg_note}"
        )
        return reason, recommendation

    if predicted_status == "Need Attention":
        reason = (
            f"Stok {label_item} ({current_stock}/{min_stock} {unit}, {pct_txt}% min) mendekati ambang "
            f"perhatian; proyeksi {horizon_days} hari ke depan diperkirakan {proj_stock_txt} {unit} "
            f"({proj_pct_txt}% min) pada laju keluar {rate_window} {rate_txt} {unit}/hari."
        )
        target_stock = max(int(math.ceil(min_stock * 1.4)), int(math.ceil(min_stock + active_rate * 5)))
        suggested_qty = max(1, target_stock - current_stock)
        pkg_note = " Pastikan pasokan kemasan siap sebelum lonjakan pesanan." if is_packaging == 1 else ""
        recommendation = (
            f"Pantau pergerakan harian dan jadwalkan pembelian sekitar {suggested_qty} {unit} dalam 2-3 hari.{pkg_note}"
        )
        return reason, recommendation

    # Safe
    reason = (
        f"Stok {label_item} berada di zona aman ({current_stock}/{min_stock} {unit}, {pct_txt}% min) "
        f"dengan estimasi kecukupan {dos_txt} hari dan proyeksi {horizon_days} hari masih {proj_stock_txt} {unit}."
    )
    recommendation = "Belum perlu restock segera; lanjutkan pemantauan rutin dan stock opname berkala."
    return reason, recommendation


class StockRiskPredictor:
    """Wrapper thread-safe (read-only after load) untuk artefak XGBoost H=3 Firaza."""

    def __init__(self, model_path: str | Path | None = None) -> None:
        self.model_path: Path = resolve_model_path(model_path)
        bundle = joblib.load(self.model_path)
        if not isinstance(bundle, dict) or "model" not in bundle:
            raise ValueError(f"Format artefak model tidak valid di {self.model_path}")

        self.bundle: dict[str, Any] = bundle
        self.model = bundle["model"]
        self.model_name: str = str(bundle.get("model_name", "XGBClassifier_H3")).strip() or "XGBClassifier_H3"
        self.horizon_days: int = int(bundle.get("horizon_days", bundle.get("horizon", 3)))
        self.feature_set: str = str(bundle.get("feature_set", "full_with_calendar"))
        self.feature_cols: list[str] = list(bundle.get("feature_cols", bundle["feature_columns"]))

        raw_id_to_label = bundle.get("id_to_label", {0: "Safe", 1: "Need Attention", 2: "Restock Priority"})
        self.id_to_label: dict[int, str] = {int(k): str(v) for k, v in raw_id_to_label.items()}
        self.test_metrics: dict[str, Any] | None = bundle.get("test_metrics")

    def predict_batch(
        self,
        items: Sequence[ItemFeatureInput],
        reference_date: date | datetime | None = None,
    ) -> PredictBatchResponse:
        """Jalankan inferensi batch pada daftar `ItemFeatureInput`."""
        raw_dicts = [item.model_dump() for item in items]
        feat_df, ref_dt = build_feature_dataframe(
            raw_dicts,
            horizon=self.horizon_days,
            reference_date=reference_date,
        )

        missing_cols = [c for c in self.feature_cols if c not in feat_df.columns]
        if missing_cols:
            raise RuntimeError(f"Fitur model tidak lengkap saat inferensi: {missing_cols}")

        X = feat_df[self.feature_cols]
        proba_matrix = np.asarray(self.model.predict_proba(X), dtype=float)
        model_classes = [int(c) for c in getattr(self.model, "classes_", list(range(proba_matrix.shape[1])))]

        predictions: list[PredictionResult] = []
        counts = {"Restock Priority": 0, "Need Attention": 0, "Safe": 0}

        for idx, item in enumerate(items):
            proba_row = proba_matrix[idx]
            best_pos = int(np.argmax(proba_row))
            pred_class_id = model_classes[best_pos]
            pred_status = self.id_to_label[pred_class_id]
            confidence = round(float(np.clip(proba_row[best_pos], 0.0, 1.0)), 4)
            confidence_level = "High" if confidence >= 0.85 else "Moderate"

            class_probabilities = {
                self.id_to_label[cid]: round(float(np.clip(prob, 0.0, 1.0)), 4)
                for cid, prob in zip(model_classes, proba_row)
            }

            row_feat = feat_df.iloc[idx]
            avg_7d = round(float(row_feat["avg_daily_out_7d"]), 2)
            avg_30d = round(float(row_feat["avg_daily_out_30d"]), 2)
            dos = round(float(row_feat["days_of_supply"]), 1)
            pct_min = round(float(row_feat["pct_of_min_stock"]), 1)
            proj_stock_7d = round(float(row_feat["est_projected_stock_7d_h"]), 2)
            proj_pct_7d = round(float(row_feat["est_projected_pct_7d_h"]), 2)
            proj_stock_30d = round(float(row_feat["est_projected_stock_30d_h"]), 2)
            proj_pct_30d = round(float(row_feat["est_projected_pct_30d_h"]), 2)
            is_pkg = int(row_feat["is_packaging"])

            reason_text, recommendation_text = _build_reason_and_recommendation(
                sku=item.sku,
                name=item.name,
                unit=item.unit,
                is_packaging=is_pkg,
                current_stock=int(row_feat["current_stock"]),
                min_stock=int(row_feat["min_stock"]),
                pct_of_min_stock=pct_min,
                avg_daily_out_7d=avg_7d,
                avg_daily_out_30d=avg_30d,
                days_of_supply=dos,
                est_projected_stock_7d_h=proj_stock_7d,
                est_projected_pct_7d_h=proj_pct_7d,
                est_projected_stock_30d_h=proj_stock_30d,
                est_projected_pct_30d_h=proj_pct_30d,
                predicted_status=pred_status,
                horizon_days=self.horizon_days,
            )

            counts[pred_status] = counts.get(pred_status, 0) + 1
            predictions.append(
                PredictionResult(
                    item_id=item.item_id,
                    sku=item.sku,
                    name=item.name,
                    category=item.category,
                    predicted_status=pred_status,  # type: ignore[arg-type]
                    confidence=confidence,
                    confidence_level=confidence_level,  # type: ignore[arg-type]
                    horizon_days=self.horizon_days,
                    model_name=self.model_name,
                    summary_source="fallback_rule_sql",
                    avg_daily_out_7d=avg_7d,
                    avg_daily_out_30d=avg_30d,
                    days_of_supply=dos,
                    pct_of_min_stock=pct_min,
                    est_projected_stock_7d_h=proj_stock_7d,
                    est_projected_pct_7d_h=proj_pct_7d,
                    class_probabilities=class_probabilities,
                    reason_text=reason_text,
                    recommendation_text=recommendation_text,
                )
            )

        return PredictBatchResponse(
            model_name=self.model_name,
            horizon_days=self.horizon_days,
            reference_date=ref_dt,
            generated_at_wib=now_wib().isoformat(timespec="seconds"),
            count=len(predictions),
            summary=PredictionSummary(
                restock_priority_count=counts["Restock Priority"],
                need_attention_count=counts["Need Attention"],
                safe_count=counts["Safe"],
            ),
            predictions=predictions,
        )
