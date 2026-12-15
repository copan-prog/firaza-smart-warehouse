"""
Pipeline Data Wrangling (Gathering -> Assessing -> Cleaning) - Firaza (A26-CS313).

Membaca data mentah di data/raw/, mengaudit seluruh anomali kualitas data,
membersihkan serta menormalisasi entitas sesuai Data Dictionary, merekonsiliasi
jejak stok kronologis (initial + in - out + opname_diff == current_stock),
lalu menyimpan output bersih ke data/processed/ dan laporan audit ke data/reports/.
"""

from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path

import pandas as pd

from config import (
    DATA_PROCESSED_DIR,
    DATA_RAW_DIR,
    REPORTS_DIR,
    VALID_CATEGORIES,
    VALID_CHANNELS,
    VALID_MOVEMENT_TYPES,
)

CHANNEL_CANONICAL = {ch.lower(): ch for ch in VALID_CHANNELS}


def _safe_str(val: object) -> str:
    if pd.isna(val):
        return ""
    return str(val).strip()


def gather_raw_data(raw_dir: Path = DATA_RAW_DIR) -> dict[str, pd.DataFrame]:
    """Tahap Gathering Data: muat ke-4 dataset mentah dari data/raw/."""
    return {
        "items": pd.read_csv(raw_dir / "raw_items.csv"),
        "product_packaging_map": pd.read_csv(raw_dir / "raw_packaging_map.csv"),
        "stock_movements": pd.read_csv(raw_dir / "raw_stock_movements.csv"),
        "stock_opname": pd.read_csv(raw_dir / "raw_stock_opname.csv"),
    }


def assess_raw_data(
    items_df: pd.DataFrame,
    pkg_df: pd.DataFrame,
    mov_df: pd.DataFrame,
    op_df: pd.DataFrame,
) -> dict:
    """Tahap Assessing Data: mengaudit kualitas 4 tabel mentah tanpa memodifikasi isi."""
    norm_skus = items_df["sku"].map(lambda x: _safe_str(x).upper())
    dup_sku_count = int(norm_skus.duplicated(keep="first").sum())
    ws_item_sku = int((items_df["sku"].astype(str) != norm_skus).sum())
    neg_min_stock = int((pd.to_numeric(items_df["min_stock"], errors="coerce").fillna(-1) < 0).sum())
    neg_init_stock = int((pd.to_numeric(items_df["initial_stock"], errors="coerce").fillna(-1) < 0).sum())
    neg_item_price = int((pd.to_numeric(items_df["unit_price"], errors="coerce").fillna(-1) < 0).sum()) if "unit_price" in items_df.columns else 0
    invalid_cat = int((~items_df["category"].map(_safe_str).isin(VALID_CATEGORIES)).sum())

    valid_item_sku_set = set(norm_skus[norm_skus != ""])
    mov_sku_norm = mov_df["sku"].map(lambda x: _safe_str(x).upper())
    mov_ch_raw = mov_df["channel"].map(lambda x: "" if pd.isna(x) else str(x))
    mov_ch_norm = mov_ch_raw.map(lambda x: CHANNEL_CANONICAL.get(x.strip().lower(), x.strip()))
    mov_qty = pd.to_numeric(mov_df["quantity"], errors="coerce")
    mov_ts = pd.to_datetime(mov_df["created_at"], errors="coerce")
    mov_up = pd.to_numeric(mov_df["unit_price"], errors="coerce").fillna(0) if "unit_price" in mov_df.columns else pd.Series(0, index=mov_df.index)
    mov_tp = pd.to_numeric(mov_df["total_price"], errors="coerce").fillna(0) if "total_price" in mov_df.columns else pd.Series(0, index=mov_df.index)
    neg_mov_price = int(((mov_up < 0) | (mov_tp < 0)).sum())

    op_sku_norm = op_df["sku"].map(lambda x: _safe_str(x).upper())
    op_reason_blank = int((op_df["reason"].map(_safe_str) == "").sum())
    op_sys = pd.to_numeric(op_df["system_stock"], errors="coerce")
    op_act = pd.to_numeric(op_df["actual_stock"], errors="coerce")
    op_diff = pd.to_numeric(op_df["difference"], errors="coerce")
    op_formula_mismatch = int(((op_act - op_sys) != op_diff).fillna(True).sum())

    return {
        "items": {
            "raw_rows": int(len(items_df)),
            "duplicate_normalized_sku": dup_sku_count,
            "whitespace_or_casing_sku": ws_item_sku,
            "negative_min_stock": neg_min_stock,
            "negative_initial_stock": neg_init_stock,
            "negative_unit_price": neg_item_price,
            "invalid_category": invalid_cat,
        },
        "product_packaging_map": {
            "raw_rows": int(len(pkg_df)),
            "non_positive_qty_per_unit": int((pd.to_numeric(pkg_df["qty_per_unit"], errors="coerce").fillna(0) <= 0).sum()),
            "self_reference_rows": int((pkg_df["finished_sku"].map(_safe_str) == pkg_df["packaging_sku"].map(_safe_str)).sum()),
        },
        "stock_movements": {
            "raw_rows": int(len(mov_df)),
            "whitespace_or_casing_issues": int(
                ((mov_df["sku"].astype(str) != mov_sku_norm) | ((mov_ch_raw != mov_ch_norm) & (mov_ch_norm != ""))).sum()
            ),
            "non_positive_quantity": int((mov_qty.fillna(0) <= 0).sum()),
            "invalid_movement_type": int((~mov_df["movement_type"].map(_safe_str).isin(VALID_MOVEMENT_TYPES)).sum()),
            "blank_channel": int((mov_ch_norm == "").sum()),
            "orphan_item_sku": int((~mov_sku_norm.isin(valid_item_sku_set)).sum()),
            "missing_or_invalid_timestamp": int(mov_ts.isna().sum()),
            "negative_price": neg_mov_price,
        },
        "stock_opname": {
            "raw_rows": int(len(op_df)),
            "blank_reason": op_reason_blank,
            "difference_formula_mismatch": op_formula_mismatch,
            "orphan_item_sku": int((~op_sku_norm.isin(valid_item_sku_set)).sum()),
        },
    }


def clean_items(items_df: pd.DataFrame) -> tuple[pd.DataFrame, list[dict]]:
    """Normalisasi SKU/nama, tolak nilai negatif/kategori invalid, dan hapus duplikat SKU."""
    dropped: list[dict] = []
    kept_rows: list[dict] = []
    seen_skus: set[str] = set()

    for idx, row in items_df.iterrows():
        sku = _safe_str(row.get("sku")).upper()
        name = _safe_str(row.get("name"))
        category = _safe_str(row.get("category"))
        unit = _safe_str(row.get("unit")) or "pcs"
        supplier_name = _safe_str(row.get("supplier_name", ""))
        ts = pd.to_datetime(row.get("created_at"), errors="coerce")

        try:
            init_s = int(row["initial_stock"])
            min_s = int(row["min_stock"])
            unit_p = int(float(row["unit_price"])) if "unit_price" in row and pd.notna(row["unit_price"]) else 0
        except (TypeError, ValueError):
            dropped.append({"table": "items", "raw_index": int(idx), "sku": sku, "reason": "invalid_numeric_stock_or_price"})
            continue

        if not sku or not name:
            dropped.append({"table": "items", "raw_index": int(idx), "sku": sku, "reason": "empty_sku_or_name"})
            continue
        if category not in VALID_CATEGORIES:
            dropped.append({"table": "items", "raw_index": int(idx), "sku": sku, "reason": f"invalid_category:{category}"})
            continue
        if init_s < 0 or min_s < 0:
            dropped.append({"table": "items", "raw_index": int(idx), "sku": sku, "reason": "negative_initial_or_min_stock"})
            continue
        if unit_p < 0:
            dropped.append({"table": "items", "raw_index": int(idx), "sku": sku, "reason": "negative_unit_price"})
            continue
        if pd.isna(ts):
            dropped.append({"table": "items", "raw_index": int(idx), "sku": sku, "reason": "invalid_timestamp"})
            continue
        if sku in seen_skus:
            dropped.append({"table": "items", "raw_index": int(idx), "sku": sku, "reason": "duplicate_sku"})
            continue

        seen_skus.add(sku)
        kept_rows.append({
            "sku": sku,
            "name": name,
            "category": category,
            "unit": unit,
            "initial_stock": init_s,
            "current_stock": init_s,
            "min_stock": min_s,
            "supplier_name": supplier_name,
            "unit_price": unit_p,
            "created_at": ts.isoformat(),
        })

    return pd.DataFrame(kept_rows), dropped


def clean_packaging_map(pkg_df: pd.DataFrame, clean_items_df: pd.DataFrame) -> tuple[pd.DataFrame, list[dict]]:
    """Validasi relasi Barang Jadi <-> Bahan Kemasan & qty_per_unit > 0."""
    cat_by_sku = dict(zip(clean_items_df["sku"], clean_items_df["category"]))
    dropped: list[dict] = []
    kept: list[dict] = []
    seen_pairs: set[tuple[str, str]] = set()

    for idx, row in pkg_df.iterrows():
        fin = _safe_str(row.get("finished_sku")).upper()
        pkg = _safe_str(row.get("packaging_sku")).upper()
        try:
            qty = int(row["qty_per_unit"])
        except (TypeError, ValueError):
            dropped.append({"table": "product_packaging_map", "raw_index": int(idx), "reason": "invalid_qty_per_unit"})
            continue

        if qty <= 0 or fin == pkg:
            dropped.append({"table": "product_packaging_map", "raw_index": int(idx), "reason": "non_positive_or_self_ref"})
            continue
        if cat_by_sku.get(fin) != "Barang Jadi" or cat_by_sku.get(pkg) != "Bahan Kemasan":
            dropped.append({"table": "product_packaging_map", "raw_index": int(idx), "reason": "invalid_category_pair"})
            continue
        if (fin, pkg) in seen_pairs:
            dropped.append({"table": "product_packaging_map", "raw_index": int(idx), "reason": "duplicate_pair"})
            continue

        seen_pairs.add((fin, pkg))
        kept.append({"finished_sku": fin, "packaging_sku": pkg, "qty_per_unit": qty})

    return pd.DataFrame(kept), dropped


def clean_and_reconcile_events(
    clean_items_df: pd.DataFrame,
    mov_df: pd.DataFrame,
    op_df: pd.DataFrame,
) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame, list[dict]]:
    """
    Bersihkan stock_movements & stock_opname, lalu replay kronologis per item
    untuk menolak Stock-Out melebihi stok tersedia dan mengunci current_stock.
    """
    dropped: list[dict] = []
    valid_skus = set(clean_items_df["sku"])
    candidates: list[dict] = []

    for idx, row in mov_df.iterrows():
        sku = _safe_str(row.get("sku")).upper()
        mtype = _safe_str(row.get("movement_type"))
        ch_raw = _safe_str(row.get("channel"))
        # Normalisasi 5 kanal dasar bila cocok; nilai baru ketikan user (FE/BE) tetap diizinkan asal non-kosong
        ch = CHANNEL_CANONICAL.get(ch_raw.lower(), ch_raw)
        counterparty = _safe_str(row.get("counterparty", ""))
        notes = _safe_str(row.get("notes"))
        ts = pd.to_datetime(row.get("created_at"), errors="coerce")

        try:
            qty = int(float(row["quantity"]))
            unit_p = int(float(row["unit_price"])) if "unit_price" in row and pd.notna(row["unit_price"]) else 0
            total_p = int(float(row["total_price"])) if "total_price" in row and pd.notna(row["total_price"]) else (qty * unit_p)
        except (TypeError, ValueError):
            dropped.append({"table": "stock_movements", "raw_index": int(idx), "sku": sku, "reason": "invalid_quantity_or_price"})
            continue

        if sku not in valid_skus:
            dropped.append({"table": "stock_movements", "raw_index": int(idx), "sku": sku, "reason": "orphan_sku"})
            continue
        if mtype not in VALID_MOVEMENT_TYPES:
            dropped.append({"table": "stock_movements", "raw_index": int(idx), "sku": sku, "reason": f"invalid_movement_type:{mtype}"})
            continue
        if qty <= 0:
            dropped.append({"table": "stock_movements", "raw_index": int(idx), "sku": sku, "reason": "non_positive_quantity"})
            continue
        if unit_p < 0 or total_p < 0:
            dropped.append({"table": "stock_movements", "raw_index": int(idx), "sku": sku, "reason": "negative_price"})
            continue
        if not ch:
            dropped.append({"table": "stock_movements", "raw_index": int(idx), "sku": sku, "reason": "blank_channel"})
            continue
        if pd.isna(ts):
            dropped.append({"table": "stock_movements", "raw_index": int(idx), "sku": sku, "reason": "missing_or_invalid_timestamp"})
            continue

        candidates.append({
            "kind": "movement",
            "raw_index": int(idx),
            "sku": sku,
            "ts": ts,
            "movement_type": mtype,
            "quantity": qty,
            "channel": ch,
            "counterparty": counterparty,
            "unit_price": unit_p,
            "total_price": total_p,
            "notes": notes,
        })

    for idx, row in op_df.iterrows():
        sku = _safe_str(row.get("sku")).upper()
        reason = _safe_str(row.get("reason"))
        ts = pd.to_datetime(row.get("audited_at"), errors="coerce")

        try:
            sys_s = int(float(row["system_stock"]))
            act_s = int(float(row["actual_stock"]))
            diff = int(float(row["difference"]))
        except (TypeError, ValueError):
            dropped.append({"table": "stock_opname", "raw_index": int(idx), "sku": sku, "reason": "invalid_numeric_opname"})
            continue

        if sku not in valid_skus:
            dropped.append({"table": "stock_opname", "raw_index": int(idx), "sku": sku, "reason": "orphan_sku"})
            continue
        if not reason:
            dropped.append({"table": "stock_opname", "raw_index": int(idx), "sku": sku, "reason": "blank_reason"})
            continue
        if sys_s < 0 or act_s < 0:
            dropped.append({"table": "stock_opname", "raw_index": int(idx), "sku": sku, "reason": "negative_opname_stock"})
            continue
        if diff != (act_s - sys_s):
            dropped.append({"table": "stock_opname", "raw_index": int(idx), "sku": sku, "reason": "difference_formula_mismatch"})
            continue
        if pd.isna(ts):
            dropped.append({"table": "stock_opname", "raw_index": int(idx), "sku": sku, "reason": "invalid_timestamp"})
            continue

        candidates.append({
            "kind": "opname",
            "raw_index": int(idx),
            "sku": sku,
            "ts": ts,
            "system_stock": sys_s,
            "actual_stock": act_s,
            "difference": diff,
            "reason": reason,
        })

    candidates.sort(key=lambda c: (c["ts"], 0 if c["kind"] == "movement" else 1, c["raw_index"]))
    running_stock = dict(zip(clean_items_df["sku"], clean_items_df["initial_stock"]))

    clean_mov_rows: list[dict] = []
    clean_op_rows: list[dict] = []

    for ev in candidates:
        sku = ev["sku"]
        cur = running_stock[sku]
        if ev["kind"] == "movement":
            qty = ev["quantity"]
            if ev["movement_type"] == "Stock-Out":
                if qty > cur:
                    dropped.append({
                        "table": "stock_movements",
                        "raw_index": ev["raw_index"],
                        "sku": sku,
                        "reason": f"stock_out_exceeds_available (qty={qty} > stock={cur})",
                    })
                    continue
                cur -= qty
            else:
                cur += qty
            running_stock[sku] = cur
            clean_mov_rows.append({
                "sku": sku,
                "movement_type": ev["movement_type"],
                "quantity": qty,
                "channel": ev["channel"],
                "counterparty": ev["counterparty"],
                "unit_price": ev["unit_price"],
                "total_price": ev["total_price"],
                "notes": ev["notes"],
                "resulting_stock": cur,
                "created_at": ev["ts"].isoformat(),
            })
        else:
            act_s = cur + ev["difference"]
            if act_s < 0:
                dropped.append({
                    "table": "stock_opname",
                    "raw_index": ev["raw_index"],
                    "sku": sku,
                    "reason": "opname_results_in_negative_stock",
                })
                continue
            running_stock[sku] = act_s
            clean_op_rows.append({
                "sku": sku,
                "system_stock": cur,
                "actual_stock": act_s,
                "difference": act_s - cur,
                "reason": ev["reason"],
                "audited_at": ev["ts"].isoformat(),
            })

    reconciled_items = clean_items_df.copy()
    reconciled_items["current_stock"] = reconciled_items["sku"].map(running_stock)

    return (
        reconciled_items,
        pd.DataFrame(clean_mov_rows),
        pd.DataFrame(clean_op_rows),
        dropped,
    )


def compute_accounting_audit(
    items_df: pd.DataFrame, mov_df: pd.DataFrame, op_df: pd.DataFrame
) -> pd.DataFrame:
    """Hitung tabel audit invarian stok: current_stock == initial + IN - OUT + opname_diff."""
    in_sum = mov_df[mov_df["movement_type"] == "Stock-In"].groupby("sku")["quantity"].sum()
    out_sum = mov_df[mov_df["movement_type"] == "Stock-Out"].groupby("sku")["quantity"].sum()
    op_sum = op_df.groupby("sku")["difference"].sum() if not op_df.empty else pd.Series(dtype=int)

    rows = []
    for _, it in items_df.iterrows():
        sku = it["sku"]
        init_s = int(it["initial_stock"])
        t_in = int(in_sum.get(sku, 0))
        t_out = int(out_sum.get(sku, 0))
        t_op = int(op_sum.get(sku, 0))
        expected = init_s + t_in - t_out + t_op
        actual = int(it["current_stock"])
        rows.append({
            "sku": sku,
            "name": it["name"],
            "initial_stock": init_s,
            "total_in": t_in,
            "total_out": t_out,
            "opname_diff": t_op,
            "expected_stock": expected,
            "current_stock": actual,
            "discrepancy": actual - expected,
        })
    return pd.DataFrame(rows)


def write_markdown_report(report: dict, out_path: Path) -> None:
    """Tulis ringkasan audit Assessing & Cleaning ke Markdown."""
    lines = [
        "# Laporan Data Wrangling (Assessing & Cleaning) — Firaza (`A26-CS313`)",
        "",
        f"- Waktu Eksekusi: `{report['executed_at']}`",
        f"- Rentang Hari Bersih (`stock_movements`): **{report['clean_summary']['movement_days']} hari** "
        f"(`{report['clean_summary']['first_day']}` s.d. `{report['clean_summary']['last_day']}`)",
        f"- Kanal Tervalidasi: `{', '.join(report['clean_summary']['channels_present'])}`",
        "",
        "## 1. Ringkasan Sebelum vs Sesudah Cleaning",
        "",
        "| Tabel | Baris Mentah | Baris Bersih | Baris Ditolak/Dihapus |",
        "| :--- | :---: | :---: | :---: |",
    ]
    for tbl in ("items", "product_packaging_map", "stock_movements", "stock_opname"):
        raw_c = report["assessing"][tbl]["raw_rows"]
        clean_c = report["clean_summary"]["row_counts"][tbl]
        lines.append(f"| `{tbl}` | {raw_c} | {clean_c} | {raw_c - clean_c} |")

    lines.extend([
        "",
        "## 2. Temuan Assessing & Penanganan Anomali",
        "",
        "```json",
        json.dumps(report["assessing"], indent=2, ensure_ascii=False),
        "```",
        "",
        "## 3. Daftar Baris Ditolak saat Cleaning",
        "",
        "| Tabel | Indeks Mentah | SKU | Alasan Penolakan |",
        "| :--- | :---: | :--- | :--- |",
    ])
    for d in report["dropped_records"]:
        lines.append(f"| `{d['table']}` | {d['raw_index']} | `{d.get('sku', '-')}` | {d['reason']} |")

    lines.extend([
        "",
        "## 4. Verifikasi Invarian Stok (`current_stock == initial + IN - OUT + opname_diff`)",
        "",
        f"- Total item selisih akuntansi != 0: **{report['clean_summary']['accounting_discrepancy_count']}**",
    ])
    out_path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def run_wrangling_pipeline(
    raw_dir: Path = DATA_RAW_DIR,
    processed_dir: Path = DATA_PROCESSED_DIR,
    reports_dir: Path = REPORTS_DIR,
) -> dict:
    """Jalankan end-to-end Gathering -> Assessing -> Cleaning dan simpan hasil ke disk."""
    processed_dir.mkdir(parents=True, exist_ok=True)
    reports_dir.mkdir(parents=True, exist_ok=True)

    raw = gather_raw_data(raw_dir)
    assessing = assess_raw_data(
        raw["items"], raw["product_packaging_map"], raw["stock_movements"], raw["stock_opname"]
    )
    cleaned_items, drop_items = clean_items(raw["items"])
    cleaned_pkg, drop_pkg = clean_packaging_map(raw["product_packaging_map"], cleaned_items)
    final_items, cleaned_mov, cleaned_op, drop_events = clean_and_reconcile_events(
        cleaned_items, raw["stock_movements"], raw["stock_opname"]
    )

    audit_df = compute_accounting_audit(final_items, cleaned_mov, cleaned_op)
    discrepancies = int((audit_df["discrepancy"] != 0).sum())
    mov_dates = pd.to_datetime(cleaned_mov["created_at"]).dt.date
    dropped_all = drop_items + drop_pkg + drop_events

    final_items.to_csv(processed_dir / "items.csv", index=False)
    cleaned_pkg.to_csv(processed_dir / "product_packaging_map.csv", index=False)
    cleaned_mov.to_csv(processed_dir / "stock_movements.csv", index=False)
    cleaned_op.to_csv(processed_dir / "stock_opname.csv", index=False)

    report = {
        "executed_at": datetime.now().isoformat(),
        "assessing": assessing,
        "dropped_records": dropped_all,
        "clean_summary": {
            "row_counts": {
                "items": int(len(final_items)),
                "product_packaging_map": int(len(cleaned_pkg)),
                "stock_movements": int(len(cleaned_mov)),
                "stock_opname": int(len(cleaned_op)),
            },
            "movement_days": int((mov_dates.max() - mov_dates.min()).days + 1),
            "unique_active_days": int(mov_dates.nunique()),
            "first_day": str(mov_dates.min()),
            "last_day": str(mov_dates.max()),
            "channels_present": sorted(cleaned_mov["channel"].unique().tolist()),
            "accounting_discrepancy_count": discrepancies,
        },
    }

    (reports_dir / "wrangling_report.json").write_text(
        json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8"
    )
    write_markdown_report(report, reports_dir / "WRANGLING_REPORT.md")
    return report


def main() -> None:
    report = run_wrangling_pipeline()
    cs = report["clean_summary"]
    rc = cs["row_counts"]
    print(
        f"Wrangling selesai -> {DATA_PROCESSED_DIR}\n"
        f"  items={rc['items']}, packaging_map={rc['product_packaging_map']}, "
        f"movements={rc['stock_movements']} ({cs['movement_days']} days), "
        f"opnames={rc['stock_opname']}, dropped={len(report['dropped_records'])}, "
        f"discrepancies={cs['accounting_discrepancy_count']}"
    )


if __name__ == "__main__":
    main()
