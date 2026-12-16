"""
Modul Feature Engineering, Time-Aware Split, Baseline, & Evaluasi Bersama
Firaza Smart Warehouse & Inventory Management (A26-CS313 — DS + Backup AE).

Single Source of Truth untuk eksperimen paralel:
- DS 1 (Tio)   : RandomForestClassifier
- DS 2 (Ihsan) : XGBClassifier
- Inference API: Transformasi fitur yang sama untuk payload v_item_features_live

Prinsip Utama:
1. Nol Data Leakage:
   - Seluruh fitur X(t) hanya dihitung dari histori <= tanggal t.
   - future_out_h, projected_stock_h, projected_pct_h hanya untuk label target y(t)
     saat offline training/evaluation dan diverifikasi tidak pernah masuk ke X.
2. Invarian Akuntansi Penuh:
   - current_stock(t) = initial_stock + cumsum(Stock-In <= t)
                        - cumsum(Stock-Out <= t) + cumsum(opname_diff <= t).
3. Time-Aware Split Ketat:
   - Kronologis tanpa random shuffle (70% Train / 15% Val / 15% Test).
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime
from pathlib import Path
from typing import Iterable, Sequence

import numpy as np
import pandas as pd
from sklearn.metrics import (
    accuracy_score,
    confusion_matrix,
    f1_score,
    log_loss,
    precision_recall_fscore_support,
)

from config import (
    DATA_PROCESSED_DIR,
    WIB_TZ,
    assign_priority_label,
    compute_days_of_supply,
    compute_pct_of_min,
)

# Urutan kelas tetap (prioritas tertinggi -> teraman) agar konsisten di RF, XGBoost, & Confusion Matrix
CLASS_LABELS: tuple[str, ...] = ("Restock Priority", "Need Attention", "Safe")
LABEL_TO_INT: dict[str, int] = {lbl: idx for idx, lbl in enumerate(CLASS_LABELS)}
INT_TO_LABEL: dict[int, str] = {idx: lbl for idx, lbl in enumerate(CLASS_LABELS)}

# 7 fitur inti yang 100% selaras dengan SQL view v_item_features_live di database/schema.sql
BASE_FEATURES: tuple[str, ...] = (
    "current_stock",
    "min_stock",
    "pct_of_min_stock",
    "avg_daily_out_7d",
    "avg_daily_out_30d",
    "days_of_supply",
    "is_packaging",
)

# Fitur turunan sesuai docs/plan.md
PLAN_DERIVED_FEATURES: tuple[str, ...] = (
    "demand_spike_ratio",
    "stock_buffer",
)

# Fitur proyeksi berbasis histori (100% bebas leakage, memakai avg_daily_out_7d & 30d pada hari <= t)
PROJECTION_FEATURES: tuple[str, ...] = (
    "days_of_supply_7d",
    "est_projected_stock_7d_h",
    "est_projected_pct_7d_h",
    "est_projected_stock_30d_h",
    "est_projected_pct_30d_h",
)

DERIVED_FEATURES: tuple[str, ...] = PLAN_DERIVED_FEATURES + PROJECTION_FEATURES

# Fitur kalender pada tanggal t (WIB)
CALENDAR_FEATURES: tuple[str, ...] = (
    "day_of_week",
    "is_weekend",
    "is_payday_window",
)

# Paket fitur standar untuk eksperimen ablasi yang seragam antara RF & XGBoost
FEATURE_SETS: dict[str, tuple[str, ...]] = {
    "base_7": BASE_FEATURES,
    "base_plus_plan_derived": BASE_FEATURES + PLAN_DERIVED_FEATURES,
    "base_plus_derived": BASE_FEATURES + DERIVED_FEATURES,
    "full_with_calendar": BASE_FEATURES + DERIVED_FEATURES + CALENDAR_FEATURES,
}

# Kolom terlarang masuk ke matriks fitur X (target, leakage masa depan, dan identitas SKU/waktu)
FORBIDDEN_FEATURE_COLS: frozenset[str] = frozenset(
    {
        "future_out_h",
        "projected_stock_h",
        "projected_pct_h",
        "target_status",
        "target_code",
        "sku",
        "item_id",
        "name",
        "category",
        "snapshot_date",
        "split",
    }
)

WARMUP_DAYS: int = 29  # Lewati 29 hari pertama agar snapshot pertama punya window 30 hari penuh [t-29..t]
DEFAULT_SPLIT_RATIOS: tuple[float, float, float] = (0.70, 0.15, 0.15)


@dataclass(frozen=True)
class TimeSplitDataset:
    """Bundel dataset terpisah kronologis siap pakai untuk pelatihan & evaluasi model."""

    horizon: int
    feature_set_name: str
    feature_cols: tuple[str, ...]
    train_df: pd.DataFrame
    val_df: pd.DataFrame
    test_df: pd.DataFrame

    @property
    def X_train(self) -> pd.DataFrame:
        return self.train_df[list(self.feature_cols)].copy()

    @property
    def y_train(self) -> pd.Series:
        return self.train_df["target_status"].copy()

    @property
    def y_train_code(self) -> np.ndarray:
        return self.train_df["target_code"].to_numpy(dtype=int)

    @property
    def X_val(self) -> pd.DataFrame:
        return self.val_df[list(self.feature_cols)].copy()

    @property
    def y_val(self) -> pd.Series:
        return self.val_df["target_status"].copy()

    @property
    def y_val_code(self) -> np.ndarray:
        return self.val_df["target_code"].to_numpy(dtype=int)

    @property
    def X_test(self) -> pd.DataFrame:
        return self.test_df[list(self.feature_cols)].copy()

    @property
    def y_test(self) -> pd.Series:
        return self.test_df["target_status"].copy()

    @property
    def y_test_code(self) -> np.ndarray:
        return self.test_df["target_code"].to_numpy(dtype=int)


def load_processed_tables(
    data_dir: Path = DATA_PROCESSED_DIR,
) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """Muat 3 tabel bersih yang dibutuhkan untuk rekonstruksi snapshot harian."""
    items_df = pd.read_csv(data_dir / "items.csv")
    mov_df = pd.read_csv(data_dir / "stock_movements.csv")
    op_df = pd.read_csv(data_dir / "stock_opname.csv")
    return items_df, mov_df, op_df


def add_derived_features(
    df: pd.DataFrame,
    horizon: int,
    reference_date: date | datetime | pd.Timestamp | None = None,
) -> pd.DataFrame:
    """
    Hitung seluruh fitur turunan, proyeksi berbasis histori, dan fitur kalender
    dari 7 fitur inti v_item_features_live.

    Fungsi ini sengaja dibuat stateless dan deterministik agar 100% identik antara:
    - Offline training/evaluation (memakai kolom `snapshot_date` pada df)
    - Live inference di FastAPI `/predict` (memakai `reference_date` WIB saat ini)
    """
    if horizon <= 0:
        raise ValueError(f"horizon harus > 0, diterima: {horizon}")

    missing_base = [c for c in BASE_FEATURES if c not in df.columns]
    if missing_base:
        raise ValueError(f"Kolom fitur dasar tidak lengkap: {missing_base}")

    out = df.copy()

    cur_stock = out["current_stock"].astype(float)
    min_stock = out["min_stock"].astype(float)
    safe_min_stock = np.maximum(min_stock, 1.0)
    avg7 = out["avg_daily_out_7d"].astype(float)
    avg30 = out["avg_daily_out_30d"].astype(float)

    # 1. Fitur turunan sesuai docs/plan.md
    out["demand_spike_ratio"] = np.round(avg7 / np.maximum(avg30, 0.01), 4)
    out["stock_buffer"] = cur_stock - min_stock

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

    # 3. Fitur kalender berdasarkan tanggal t (WIB)
    if "snapshot_date" in out.columns:
        dt_series = pd.to_datetime(out["snapshot_date"])
        dow = dt_series.dt.day_of_week
        dom = dt_series.dt.day
    else:
        if reference_date is None:
            ref_dt = datetime.now(WIB_TZ).date()
        elif isinstance(reference_date, datetime):
            ref_dt = reference_date.astimezone(WIB_TZ).date() if reference_date.tzinfo else reference_date.date()
        elif isinstance(reference_date, pd.Timestamp):
            ref_dt = reference_date.tz_convert(WIB_TZ).date() if reference_date.tzinfo else reference_date.date()
        else:
            ref_dt = reference_date
        dow = pd.Series(ref_dt.weekday(), index=out.index)
        dom = pd.Series(ref_dt.day, index=out.index)

    out["day_of_week"] = dow.astype(int)
    out["is_weekend"] = dow.isin([5, 6]).astype(int)
    out["is_payday_window"] = dom.isin([25, 26, 27]).astype(int)

    return out


def assign_future_risk_label(projected_stock_h: float, projected_pct_h: float) -> str:
    """Aturan pelabelan target 3 kelas untuk horizon H hari ke depan (docs/plan.md §2.3)."""
    if projected_stock_h <= 0.0 or projected_pct_h < 100.0:
        return "Restock Priority"
    if projected_pct_h <= 125.0:
        return "Need Attention"
    return "Safe"


def _build_daily_inventory_panel(
    items_df: pd.DataFrame,
    mov_df: pd.DataFrame,
    op_df: pd.DataFrame,
) -> pd.DataFrame:
    """
    Rekonstruksi panel harian (tanggal WIB x SKU) dengan invarian akuntansi penuh:
    current_stock(t) = initial_stock + cumsum(IN <= t) - cumsum(OUT <= t) + cumsum(opname_diff <= t)
    """
    mov = mov_df.copy()
    mov["date_wib"] = pd.to_datetime(mov["created_at"]).dt.tz_convert(WIB_TZ).dt.normalize()

    op = op_df.copy()
    op["date_wib"] = pd.to_datetime(op["audited_at"]).dt.tz_convert(WIB_TZ).dt.normalize()

    min_day = mov["date_wib"].min()
    max_day = mov["date_wib"].max()
    all_days = pd.date_range(min_day, max_day, freq="D", tz=WIB_TZ)

    panels: list[pd.DataFrame] = []
    for _, item in items_df.iterrows():
        sku = str(item["sku"])
        init_stock = int(item["initial_stock"])
        min_stock = int(item["min_stock"])
        expected_end_stock = int(item["current_stock"])
        is_pkg = 1 if str(item["category"]) == "Bahan Kemasan" else 0

        m_sku = mov[mov["sku"] == sku]
        in_daily = (
            m_sku[m_sku["movement_type"] == "Stock-In"]
            .groupby("date_wib")["quantity"]
            .sum()
            .reindex(all_days, fill_value=0)
        )
        out_daily = (
            m_sku[m_sku["movement_type"] == "Stock-Out"]
            .groupby("date_wib")["quantity"]
            .sum()
            .reindex(all_days, fill_value=0)
        )
        op_daily = (
            op[op["sku"] == sku]
            .groupby("date_wib")["difference"]
            .sum()
            .reindex(all_days, fill_value=0)
        )

        stock_series = init_stock + (in_daily - out_daily + op_daily).cumsum()
        if (stock_series < 0).any():
            raise AssertionError(f"Saldo harian negatif terdeteksi untuk SKU {sku}")
        if int(stock_series.iloc[-1]) != expected_end_stock:
            raise AssertionError(
                f"Invarian akuntansi gagal untuk {sku}: "
                f"rekonstruksi={int(stock_series.iloc[-1])} != items.current_stock={expected_end_stock}"
            )

        out_7d_sum = out_daily.rolling(window=7, min_periods=1).sum()
        out_30d_sum = out_daily.rolling(window=30, min_periods=1).sum()
        avg_7d = np.round(out_7d_sum.to_numpy(dtype=float) / 7.0, 2)
        avg_30d = np.round(out_30d_sum.to_numpy(dtype=float) / 30.0, 2)
        stocks_int = stock_series.to_numpy(dtype=int)

        pct_vals = np.array([compute_pct_of_min(int(s), min_stock) for s in stocks_int], dtype=float)
        dos_vals = np.array(
            [compute_days_of_supply(int(s), float(a30)) for s, a30 in zip(stocks_int, avg_30d)],
            dtype=float,
        )

        panels.append(
            pd.DataFrame(
                {
                    "snapshot_date": all_days.tz_localize(None),
                    "sku": sku,
                    "name": str(item["name"]),
                    "category": str(item["category"]),
                    "daily_out": out_daily.to_numpy(dtype=int),
                    "current_stock": stocks_int,
                    "min_stock": min_stock,
                    "pct_of_min_stock": pct_vals,
                    "avg_daily_out_7d": avg_7d,
                    "avg_daily_out_30d": avg_30d,
                    "days_of_supply": dos_vals,
                    "is_packaging": is_pkg,
                }
            )
        )

    panel_df = pd.concat(panels, ignore_index=True)
    panel_df = panel_df.sort_values(["snapshot_date", "sku"]).reset_index(drop=True)
    return panel_df


def build_snapshot_dataframe(
    horizon: int,
    data_dir: Path = DATA_PROCESSED_DIR,
    warmup_days: int = WARMUP_DAYS,
) -> pd.DataFrame:
    """
    Bangun dataset snapshot harian berlabel untuk horizon H hari ke depan (mis. H=3 atau H=7).
    - Melewati `warmup_days` (29 hari pertama) agar window 30 hari utuh.
    - Melewati `horizon` hari terakhir agar target `future_out_h` nyata dan lengkap.
    """
    if horizon <= 0:
        raise ValueError(f"horizon harus > 0, diterima: {horizon}")

    items_df, mov_df, op_df = load_processed_tables(data_dir)
    panel = _build_daily_inventory_panel(items_df, mov_df, op_df)

    # Hitung total permintaan keluar aktual selama [t+1 .. t+H] per SKU (HANYA untuk label target)
    panel = panel.sort_values(["sku", "snapshot_date"]).reset_index(drop=True)
    future_out = pd.Series(0.0, index=panel.index)
    for step in range(1, horizon + 1):
        future_out = future_out + panel.groupby("sku")["daily_out"].shift(-step)
    panel["future_out_h"] = future_out

    unique_days = np.sort(panel["snapshot_date"].unique())
    if len(unique_days) <= warmup_days + horizon:
        raise ValueError("Jumlah hari terlalu pendek untuk warmup_days + horizon.")

    first_valid_day = unique_days[warmup_days]
    last_valid_day = unique_days[-1 - horizon]

    snap = panel[
        (panel["snapshot_date"] >= first_valid_day) & (panel["snapshot_date"] <= last_valid_day)
    ].copy()
    if snap["future_out_h"].isna().any():
        raise AssertionError("Terdapat nilai NaN pada future_out_h setelah pemangkasan tail guard.")

    snap["future_out_h"] = snap["future_out_h"].astype(int)
    snap["projected_stock_h"] = snap["current_stock"] - snap["future_out_h"]
    snap["projected_pct_h"] = np.round(
        (snap["projected_stock_h"] / np.maximum(snap["min_stock"], 1)) * 100.0,
        2,
    )
    snap["target_status"] = [
        assign_future_risk_label(float(ps), float(pp))
        for ps, pp in zip(snap["projected_stock_h"], snap["projected_pct_h"])
    ]
    snap["target_code"] = snap["target_status"].map(LABEL_TO_INT).astype(int)

    # Tambahkan seluruh fitur turunan & kalender secara konsisten
    snap = add_derived_features(snap, horizon=horizon)

    # Buang kolom bantu harian mentah (daily_out pada hari t sudah terwakili di rolling window)
    snap = snap.drop(columns=["daily_out"])
    snap = snap.sort_values(["snapshot_date", "sku"]).reset_index(drop=True)
    return snap


def build_live_snapshot(
    horizon: int,
    data_dir: Path = DATA_PROCESSED_DIR,
) -> pd.DataFrame:
    """
    Bangun snapshot hari terakhir (hari ke-730) untuk smoke-test inferensi live,
    menyerupai output SQL view v_item_features_live.
    """
    items_df, mov_df, op_df = load_processed_tables(data_dir)
    panel = _build_daily_inventory_panel(items_df, mov_df, op_df)
    last_day = panel["snapshot_date"].max()
    live = panel[panel["snapshot_date"] == last_day].drop(columns=["daily_out"]).copy()
    live = add_derived_features(live, horizon=horizon)
    return live.sort_values("sku").reset_index(drop=True)


def validate_no_leakage(
    feature_cols: Sequence[str],
    df: pd.DataFrame | None = None,
) -> None:
    """Pastikan tidak ada kolom target/masa depan/identitas yang bocor ke fitur X."""
    leaked = set(feature_cols).intersection(FORBIDDEN_FEATURE_COLS)
    if leaked:
        raise ValueError(f"DATA LEAKAGE TERDETEKSI pada fitur X: {sorted(leaked)}")
    if df is not None:
        missing = [c for c in feature_cols if c not in df.columns]
        if missing:
            raise ValueError(f"Kolom fitur tidak ditemukan di DataFrame: {missing}")
        X = df[list(feature_cols)]
        if X.isna().any().any():
            nan_cols = X.columns[X.isna().any()].tolist()
            raise ValueError(f"Terdapat nilai NaN pada fitur X: {nan_cols}")
        if np.isinf(X.to_numpy(dtype=float)).any():
            raise ValueError("Terdapat nilai Inf pada fitur X.")


def split_time_aware(
    snapshot_df: pd.DataFrame,
    ratios: tuple[float, float, float] = DEFAULT_SPLIT_RATIOS,
) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """
    Pisahkan dataset secara kronologis ketat berdasarkan tanggal unik (tanpa random shuffle).
    Default: 70% Train / 15% Validation / 15% Test.
    """
    train_r, val_r, test_r = ratios
    if not np.isclose(train_r + val_r + test_r, 1.0):
        raise ValueError(f"Jumlah rasio split harus 1.0, diterima: {ratios}")

    unique_days = np.sort(snapshot_df["snapshot_date"].unique())
    n_days = len(unique_days)
    train_end_idx = int(n_days * train_r)
    val_end_idx = int(n_days * (train_r + val_r))

    train_cutoff = unique_days[train_end_idx]
    val_cutoff = unique_days[val_end_idx]

    train_df = snapshot_df[snapshot_df["snapshot_date"] < train_cutoff].copy().reset_index(drop=True)
    val_df = (
        snapshot_df[
            (snapshot_df["snapshot_date"] >= train_cutoff)
            & (snapshot_df["snapshot_date"] < val_cutoff)
        ]
        .copy()
        .reset_index(drop=True)
    )
    test_df = snapshot_df[snapshot_df["snapshot_date"] >= val_cutoff].copy().reset_index(drop=True)

    # Guardrail anti-overlap kronologis
    if not (train_df["snapshot_date"].max() < val_df["snapshot_date"].min()):
        raise AssertionError("Overlap tanggal antara Train dan Validation!")
    if not (val_df["snapshot_date"].max() < test_df["snapshot_date"].min()):
        raise AssertionError("Overlap tanggal antara Validation dan Test!")

    train_df["split"] = "train"
    val_df["split"] = "val"
    test_df["split"] = "test"
    return train_df, val_df, test_df


def build_modeling_dataset(
    horizon: int,
    feature_set: str = "full_with_calendar",
    data_dir: Path = DATA_PROCESSED_DIR,
    ratios: tuple[float, float, float] = DEFAULT_SPLIT_RATIOS,
) -> TimeSplitDataset:
    """
    API utama bagi skrip/notebook Random Forest (Tio) dan XGBoost (Ihsan).
    Menjamin dataset, fitur, split waktu, dan validasi anti-leakage 100% identik.
    """
    if feature_set not in FEATURE_SETS:
        raise ValueError(f"feature_set tidak dikenal: '{feature_set}'. Pilihan: {list(FEATURE_SETS)}")

    feature_cols = FEATURE_SETS[feature_set]
    snap = build_snapshot_dataframe(horizon=horizon, data_dir=data_dir)
    validate_no_leakage(feature_cols, snap)
    train_df, val_df, test_df = split_time_aware(snap, ratios=ratios)

    return TimeSplitDataset(
        horizon=horizon,
        feature_set_name=feature_set,
        feature_cols=feature_cols,
        train_df=train_df,
        val_df=val_df,
        test_df=test_df,
    )


def predict_rule_baseline(df: pd.DataFrame) -> np.ndarray:
    """
    Baseline 1 (docs/plan.md §3.1):
    Memprediksi risiko masa depan hanya memakai aturan status hari yang sama (v1).
    """
    preds = [
        assign_priority_label(int(cur), float(pct), float(dos))
        for cur, pct, dos in zip(
            df["current_stock"],
            df["pct_of_min_stock"],
            df["days_of_supply"],
        )
    ]
    return np.array(preds, dtype=object)


def predict_linear_projection_baseline(df: pd.DataFrame, rate_source: str = "30d") -> np.ndarray:
    """
    Baseline 2 (Heuristik Proyeksi Linear Tanpa ML):
    Memproyeksikan sisa stok H hari memakai laju rata-rata historis (30d atau 7d)
    lalu menerapkan ambang batas 3 kelas secara deterministik.
    """
    if rate_source == "30d":
        stock_col, pct_col = "est_projected_stock_30d_h", "est_projected_pct_30d_h"
    elif rate_source == "7d":
        stock_col, pct_col = "est_projected_stock_7d_h", "est_projected_pct_7d_h"
    else:
        raise ValueError("rate_source harus '30d' atau '7d'")

    preds = [
        assign_future_risk_label(float(ps), float(pp))
        for ps, pp in zip(df[stock_col], df[pct_col])
    ]
    return np.array(preds, dtype=object)


def evaluate_predictions(
    y_true: Sequence[str] | np.ndarray | pd.Series,
    y_pred: Sequence[str] | np.ndarray | pd.Series,
    y_proba: np.ndarray | None = None,
    proba_classes: Sequence[str] | None = None,
) -> dict:
    """
    Fungsi evaluasi terstandar untuk Baseline, Random Forest, dan XGBoost.
    Mengembalikan Macro F1, Recall Restock Priority, metrik per kelas,
    Confusion Matrix (urutan CLASS_LABELS), dan jumlah False Negative kritis.
    """
    y_t = np.asarray(y_true, dtype=object)
    y_p = np.asarray(y_pred, dtype=object)

    labels = list(CLASS_LABELS)
    prec, rec, f1s, supp = precision_recall_fscore_support(
        y_t,
        y_p,
        labels=labels,
        average=None,
        zero_division=0,
    )
    cm = confusion_matrix(y_t, y_p, labels=labels)

    per_class = {
        lbl: {
            "precision": round(float(prec[i]), 4),
            "recall": round(float(rec[i]), 4),
            "f1": round(float(f1s[i]), 4),
            "support": int(supp[i]),
        }
        for i, lbl in enumerate(labels)
    }

    # False Negative paling berbahaya di gudang: sebenarnya Restock Priority tapi diprediksi Safe
    critical_fn_as_safe = int(((y_t == "Restock Priority") & (y_p == "Safe")).sum())

    result: dict = {
        "macro_f1": round(float(f1_score(y_t, y_p, labels=labels, average="macro", zero_division=0)), 4),
        "weighted_f1": round(float(f1_score(y_t, y_p, labels=labels, average="weighted", zero_division=0)), 4),
        "accuracy": round(float(accuracy_score(y_t, y_p)), 4),
        "restock_priority_recall": per_class["Restock Priority"]["recall"],
        "restock_priority_precision": per_class["Restock Priority"]["precision"],
        "restock_priority_f1": per_class["Restock Priority"]["f1"],
        "critical_fn_as_safe": critical_fn_as_safe,
        "per_class": per_class,
        "confusion_matrix_labels": labels,
        "confusion_matrix": cm.tolist(),
    }

    if y_proba is not None:
        proba_arr = np.asarray(y_proba, dtype=float)
        if proba_classes is not None:
            cls_list = list(proba_classes)
            # Reorder kolom probabilitas agar urut sesuai CLASS_LABELS
            idx_order = [cls_list.index(lbl) for lbl in labels]
            proba_ordered = proba_arr[:, idx_order]
        else:
            proba_ordered = proba_arr
        y_t_codes = np.array([LABEL_TO_INT[str(v)] for v in y_t], dtype=int)
        result["log_loss"] = round(
            float(log_loss(y_t_codes, proba_ordered, labels=list(range(len(labels))))),
            4,
        )
        result["mean_max_confidence"] = round(float(np.max(proba_ordered, axis=1).mean()), 4)

    return result


def summarize_dataset(ds: TimeSplitDataset) -> dict:
    """Ringkas statistik jumlah baris, rentang tanggal, & distribusi kelas per split."""
    summary: dict = {
        "horizon": ds.horizon,
        "feature_set": ds.feature_set_name,
        "num_features": len(ds.feature_cols),
        "features": list(ds.feature_cols),
        "total_rows": len(ds.train_df) + len(ds.val_df) + len(ds.test_df),
        "splits": {},
    }
    for name, part in (("train", ds.train_df), ("val", ds.val_df), ("test", ds.test_df)):
        counts = {lbl: int((part["target_status"] == lbl).sum()) for lbl in CLASS_LABELS}
        pcts = {lbl: round(counts[lbl] / len(part) * 100.0, 2) for lbl in CLASS_LABELS}
        summary["splits"][name] = {
            "rows": len(part),
            "days": int(part["snapshot_date"].nunique()),
            "date_min": str(part["snapshot_date"].min().date()),
            "date_max": str(part["snapshot_date"].max().date()),
            "class_counts": counts,
            "class_pct": pcts,
        }
    return summary


def _print_self_check(horizons: Iterable[int] = (3, 7)) -> None:
    """Jalankan validasi end-to-end snapshot, anti-leakage, split waktu, & benchmark baseline."""
    for h in horizons:
        ds = build_modeling_dataset(horizon=h, feature_set="full_with_calendar")
        info = summarize_dataset(ds)
        print("=" * 78)
        print(
            f"HORIZON H={h} | Total={info['total_rows']} baris | "
            f"Fitur ({info['num_features']}): {', '.join(info['features'])}"
        )
        for sp_name, sp in info["splits"].items():
            print(
                f"  {sp_name.upper():5s}: {sp['rows']:4d} baris ({sp['days']:3d} hari: "
                f"{sp['date_min']} .. {sp['date_max']}) | counts={sp['class_counts']} | pct={sp['class_pct']}"
            )

        for b_name, b_preds in (
            ("Baseline 1: Rule Same-Day (v1)", predict_rule_baseline(ds.test_df)),
            ("Baseline 2: Linear Proj (30d)", predict_linear_projection_baseline(ds.test_df, "30d")),
            ("Baseline 3: Linear Proj (7d)", predict_linear_projection_baseline(ds.test_df, "7d")),
        ):
            m = evaluate_predictions(ds.y_test, b_preds)
            print(
                f"  [TEST] {b_name:32s} -> Macro F1={m['macro_f1']:.4f} | "
                f"Recall(Restock)={m['restock_priority_recall']:.4f} | "
                f"Critical FN(as Safe)={m['critical_fn_as_safe']}"
            )

    # Uji juga build_live_snapshot (hari ke-730) & stateless add_derived_features tanpa snapshot_date
    live_df = build_live_snapshot(horizon=3)
    live_only_base = live_df[list(BASE_FEATURES)].copy()
    live_from_api = add_derived_features(live_only_base, horizon=3, reference_date=date(2026, 12, 9))
    validate_no_leakage(FEATURE_SETS["full_with_calendar"], live_from_api)
    assert len(live_df) == 8, f"Ekspektasi 8 SKU live, didapat {len(live_df)}"
    print("=" * 78)
    print("OK: Semua validasi invarian stok, anti-leakage, split kronologis, dan live inference lulus.")


if __name__ == "__main__":
    _print_self_check()
