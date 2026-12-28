"""Feature engineering stateless & deterministik untuk live inference Firaza.

Rumus pada modul ini 100% identik dengan `ds_ml/src/feature_engineering.py`
dan `ds_ml/src/config.py`, namun berdiri sendiri agar `ai-service/` bisa
di-deploy secara independen (Render / Hugging Face Spaces / Docker).
"""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from typing import Any, Sequence
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import numpy as np
import pandas as pd

try:
    WIB_TZ: timezone | ZoneInfo = ZoneInfo("Asia/Jakarta")
except ZoneInfoNotFoundError:
    WIB_TZ = timezone(timedelta(hours=7))

BASE_FEATURES: tuple[str, ...] = (
    "current_stock",
    "min_stock",
    "pct_of_min_stock",
    "avg_daily_out_7d",
    "avg_daily_out_30d",
    "days_of_supply",
    "is_packaging",
)

DERIVED_FEATURES: tuple[str, ...] = (
    "demand_spike_ratio",
    "stock_buffer",
    "days_of_supply_7d",
    "est_projected_stock_7d_h",
    "est_projected_pct_7d_h",
    "est_projected_stock_30d_h",
    "est_projected_pct_30d_h",
)

CALENDAR_FEATURES: tuple[str, ...] = (
    "day_of_week",
    "is_weekend",
    "is_payday_window",
)

ALL_FEATURES: tuple[str, ...] = BASE_FEATURES + DERIVED_FEATURES + CALENDAR_FEATURES


def now_wib() -> datetime:
    """Kembalikan timestamp saat ini dalam zona waktu WIB (Asia/Jakarta)."""
    return datetime.now(WIB_TZ)


def resolve_reference_date(reference_date: date | datetime | None = None) -> date:
    """Konversi tanggal referensi menjadi objek `date` berbasis WIB."""
    if reference_date is None:
        return now_wib().date()
    if isinstance(reference_date, datetime):
        if reference_date.tzinfo is not None:
            return reference_date.astimezone(WIB_TZ).date()
        return reference_date.date()
    return reference_date


def compute_pct_of_min(current_stock: float, min_stock: float) -> float:
    """Persentase stok terhadap batas minimum (aman dari pembagian nol)."""
    if min_stock <= 0:
        return 100.0 if current_stock > 0 else 0.0
    return round((current_stock / min_stock) * 100.0, 1)


def compute_days_of_supply(current_stock: float, avg_daily_out_30d: float) -> float:
    """Estimasi hari habis berbasis laju keluar rata-rata 30 hari (cap 99.0 jika laju 0)."""
    if avg_daily_out_30d <= 0:
        return 99.0
    return round(current_stock / avg_daily_out_30d, 1)


def resolve_is_packaging(is_packaging: bool | int | None, category: str | None) -> int:
    """Normalisasi flag `is_packaging` menjadi integer `0` atau `1`."""
    if is_packaging is not None:
        return 1 if bool(is_packaging) else 0
    if category is not None and category.strip().lower() == "bahan kemasan":
        return 1
    return 0


def build_feature_dataframe(
    items: Sequence[dict[str, Any]],
    horizon: int = 3,
    reference_date: date | datetime | None = None,
) -> tuple[pd.DataFrame, date]:
    """Bangun DataFrame berisi 17 fitur model XGBoost dari input `v_item_features_live`.

    Jika `pct_of_min_stock`, `days_of_supply`, atau `is_packaging` tidak dikirim
    oleh pemanggil API, nilainya dihitung otomatis dengan rumus identik SQL/DS.
    """
    if horizon <= 0:
        raise ValueError(f"horizon harus > 0, diterima: {horizon}")
    if not items:
        raise ValueError("Daftar items tidak boleh kosong.")

    rows: list[dict[str, Any]] = []
    for raw in items:
        current_stock = int(raw["current_stock"])
        min_stock = int(raw["min_stock"])
        avg_7d = round(float(raw["avg_daily_out_7d"]), 2)
        avg_30d = round(float(raw["avg_daily_out_30d"]), 2)

        pct_raw = raw.get("pct_of_min_stock")
        pct_of_min = (
            round(float(pct_raw), 1)
            if pct_raw is not None
            else compute_pct_of_min(current_stock, min_stock)
        )

        dos_raw = raw.get("days_of_supply")
        days_of_supply = (
            round(float(dos_raw), 1)
            if dos_raw is not None
            else compute_days_of_supply(current_stock, avg_30d)
        )

        is_pkg = resolve_is_packaging(raw.get("is_packaging"), raw.get("category"))

        rows.append(
            {
                "current_stock": current_stock,
                "min_stock": min_stock,
                "pct_of_min_stock": pct_of_min,
                "avg_daily_out_7d": avg_7d,
                "avg_daily_out_30d": avg_30d,
                "days_of_supply": days_of_supply,
                "is_packaging": is_pkg,
            }
        )

    out = pd.DataFrame(rows)

    cur_stock = out["current_stock"].astype(float)
    min_s = out["min_stock"].astype(float)
    safe_min_stock = np.maximum(min_s, 1.0)
    avg7 = out["avg_daily_out_7d"].astype(float)
    avg30 = out["avg_daily_out_30d"].astype(float)

    # 1. Fitur turunan rasio lonjakan & buffer stok
    out["demand_spike_ratio"] = np.round(avg7 / np.maximum(avg30, 0.01), 4)
    out["stock_buffer"] = cur_stock - min_s

    # 2. Fitur proyeksi berbasis histori (100% bebas leakage)
    out["days_of_supply_7d"] = np.where(
        avg7 > 0.0,
        np.round(cur_stock / avg7, 1),
        99.0,
    )
    est_stock_7d = cur_stock - (avg7 * float(horizon))
    est_stock_30d = cur_stock - (avg30 * float(horizon))
    out["est_projected_stock_7d_h"] = np.round(est_stock_7d, 2)
    out["est_projected_pct_7d_h"] = np.round((est_stock_7d / safe_min_stock) * 100.0, 2)
    out["est_projected_stock_30d_h"] = np.round(est_stock_30d, 2)
    out["est_projected_pct_30d_h"] = np.round((est_stock_30d / safe_min_stock) * 100.0, 2)

    # 3. Fitur kalender WIB
    ref_dt = resolve_reference_date(reference_date)
    dow = int(ref_dt.weekday())
    out["day_of_week"] = dow
    out["is_weekend"] = int(dow in (5, 6))
    out["is_payday_window"] = int(ref_dt.day in (25, 26, 27))

    return out, ref_dt
