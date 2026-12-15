"""
Seeder Database PostgreSQL Cloud (Neon / Lokal Cadangan) - Firaza (A26-CS313).

Mengisi 5 tabel inti dari data/processed/ secara atomik dalam 1 transaksi:
1. items (8 SKU aktif)
2. product_packaging_map (4 relasi kemasan)
3. stock_movements (4.353 mutasi bersih via batch executemany)
4. stock_opname (8 catatan audit fisik)
5. ai_predictions_log (8 log prediksi baseline awal & ringkasan SQL)

Mendukung --dry-run untuk validasi lokal sebelum menulis ke Neon.
"""

from __future__ import annotations

import argparse
import math
import os
import uuid

import pandas as pd

from config import (
    DATA_PROCESSED_DIR,
    PROJECT_ROOT,
    SCHEMA_PATH,
    assign_priority_label,
    compute_days_of_supply,
    compute_pct_of_min,
)


def compute_initial_predictions(
    items_df: pd.DataFrame,
    pkg_df: pd.DataFrame,
    mov_df: pd.DataFrame,
) -> tuple[list[dict], str]:
    """Hitung fitur 7/30 hari dan prediksi baseline awal yang 100% grounded ke CSV bersih."""
    mov = mov_df.copy()
    mov["dt"] = pd.to_datetime(mov["created_at"])
    max_day = mov["dt"].max().normalize()

    cutoff_7d = max_day - pd.Timedelta(days=6)
    cutoff_30d = max_day - pd.Timedelta(days=29)

    out_mov = mov[mov["movement_type"] == "Stock-Out"]
    out_7d_map = (
        out_mov[out_mov["dt"].dt.normalize() >= cutoff_7d.normalize()]
        .groupby("sku")["quantity"]
        .sum()
        .to_dict()
    )
    out_30d_map = (
        out_mov[out_mov["dt"].dt.normalize() >= cutoff_30d.normalize()]
        .groupby("sku")["quantity"]
        .sum()
        .to_dict()
    )

    stock_by_sku = dict(zip(items_df["sku"], items_df["current_stock"]))
    name_by_sku = dict(zip(items_df["sku"], items_df["name"]))

    bottlenecks: list[dict] = []
    for fin_sku, group in pkg_df.groupby("finished_sku"):
        fin_stock = int(stock_by_sku[fin_sku])
        cap = min(
            math.floor(int(stock_by_sku[r["packaging_sku"]]) / int(r["qty_per_unit"]))
            for _, r in group.iterrows()
        )
        max_packets = min(fin_stock, cap)
        if fin_stock > 0 and cap < fin_stock:
            bottlenecks.append({
                "sku": fin_sku,
                "name": name_by_sku[fin_sku],
                "current_stock": fin_stock,
                "max_packets": max_packets,
            })

    preds: list[dict] = []
    restock_names: list[str] = []
    for _, it in items_df.iterrows():
        sku = it["sku"]
        cur = int(it["current_stock"])
        min_s = int(it["min_stock"])
        avg7 = round(float(out_7d_map.get(sku, 0)) / 7.0, 2)
        avg30 = round(float(out_30d_map.get(sku, 0)) / 30.0, 2)
        dos = compute_days_of_supply(cur, avg30)
        pct = compute_pct_of_min(cur, min_s)
        status = assign_priority_label(cur, pct, dos)
        if status == "Restock Priority":
            restock_names.append(it["name"])

        gap = max(0, min_s - cur)
        if status == "Restock Priority":
            rec = f"Prioritaskan pengadaan minimal {max(gap, 1)} {it['unit']} untuk kembali di atas batas minimum ({min_s} {it['unit']})."
        elif status == "Need Attention":
            rec = "Pantau stok 7 hari ke depan dan siapkan rencana pengadaan sebelum melewati batas minimum."
        else:
            rec = "Stok aman. Pertahankan pencatatan transaksi harian."

        reason = (
            f"Stok {it['name']} saat ini {cur} {it['unit']} ({pct:.1f}% dari batas minimum {min_s} {it['unit']}). "
            f"Laju keluar rata-rata 30 hari {avg30} {it['unit']}/hari (estimasi habis {dos} hari)."
        )
        preds.append({
            "sku": sku,
            "name": it["name"],
            "category": it["category"],
            "current_stock": cur,
            "min_stock": min_s,
            "predicted_status": status,
            "avg_daily_out_7d": avg7,
            "avg_daily_out_30d": avg30,
            "days_of_supply": dos,
            "pct_of_min_stock": pct,
            "model_name": "RuleBaseline_v1_Seed",
            "confidence": 1.0,
            "reason_text": reason,
            "recommendation_text": rec,
        })

    bn_text = ", ".join(f"{b['name']} (maks. {b['max_packets']} paket)" for b in bottlenecks) or "tidak ada"
    ai_summary = (
        f"Dari {len(items_df)} SKU aktif (data simulasi awal), terdapat {len(restock_names)} item berstatus "
        f"Restock Priority ({', '.join(restock_names) or 'tidak ada'}). "
        f"Bottleneck kemasan terdeteksi pada {len(bottlenecks)} produk: {bn_text}."
    )
    return preds, ai_summary


def seed_postgres(db_url: str, reset: bool, apply_schema: bool) -> None:
    items_df = pd.read_csv(DATA_PROCESSED_DIR / "items.csv")
    pkg_df = pd.read_csv(DATA_PROCESSED_DIR / "product_packaging_map.csv")
    mov_df = pd.read_csv(DATA_PROCESSED_DIR / "stock_movements.csv")
    op_df = pd.read_csv(DATA_PROCESSED_DIR / "stock_opname.csv")
    preds, ai_summary = compute_initial_predictions(items_df, pkg_df, mov_df)
    batch_id = f"seed-{uuid.uuid4().hex[:12]}"

    import psycopg

    with psycopg.connect(db_url) as conn:
        with conn.cursor() as cur:
            if apply_schema:
                cur.execute(SCHEMA_PATH.read_text(encoding="utf-8"))

            if reset:
                cur.execute(
                    "TRUNCATE TABLE ai_predictions_log, stock_opname, stock_movements, product_packaging_map, items RESTART IDENTITY CASCADE;"
                )
            else:
                cur.execute("SELECT COUNT(*) FROM items WHERE is_active = TRUE;")
                if cur.fetchone()[0] > 0:
                    raise RuntimeError(
                        "Tabel items sudah berisi data. Jalankan ulang dengan --reset jika ingin mengisi ulang data simulasi bersih."
                    )

            # 1. Insert items dan ambil mapping sku -> item_id asli dari DB
            sku_to_id: dict[str, int] = {}
            for _, row in items_df.iterrows():
                cur.execute(
                    """
                    INSERT INTO items (
                      sku, name, category, unit, initial_stock, current_stock,
                      min_stock, supplier_name, unit_price, created_at
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    RETURNING id;
                    """,
                    (
                        row["sku"],
                        row["name"],
                        row["category"],
                        row["unit"],
                        int(row["initial_stock"]),
                        int(row["current_stock"]),
                        int(row["min_stock"]),
                        "" if pd.isna(row.get("supplier_name", "")) else str(row.get("supplier_name", "")),
                        int(row.get("unit_price", 0)),
                        row["created_at"],
                    ),
                )
                sku_to_id[row["sku"]] = int(cur.fetchone()[0])

            # 2. Insert product_packaging_map (batch)
            pkg_params = [
                (sku_to_id[row["finished_sku"]], sku_to_id[row["packaging_sku"]], int(row["qty_per_unit"]))
                for _, row in pkg_df.iterrows()
            ]
            cur.executemany(
                "INSERT INTO product_packaging_map (finished_item_id, packaging_item_id, qty_per_unit) VALUES (%s, %s, %s);",
                pkg_params,
            )

            # 3. Insert stock_movements (streaming COPY agar ~15.000+ baris ter-upload < 1 detik ke Neon)
            with cur.copy(
                "COPY stock_movements (item_id, movement_type, quantity, channel, counterparty, unit_price, total_price, notes, resulting_stock, created_at) FROM STDIN"
            ) as copy:
                for _, row in mov_df.iterrows():
                    qty = int(row["quantity"])
                    unit_p = int(row.get("unit_price", 0))
                    total_p = int(row.get("total_price", qty * unit_p))
                    copy.write_row((
                        sku_to_id[row["sku"]],
                        row["movement_type"],
                        qty,
                        row["channel"],
                        "" if pd.isna(row.get("counterparty", "")) else str(row.get("counterparty", "")),
                        unit_p,
                        total_p,
                        "" if pd.isna(row["notes"]) else str(row["notes"]),
                        int(row["resulting_stock"]),
                        row["created_at"],
                    ))

            # 4. Insert stock_opname (batch)
            op_params = [
                (
                    sku_to_id[row["sku"]],
                    int(row["system_stock"]),
                    int(row["actual_stock"]),
                    int(row["difference"]),
                    row["reason"],
                    row["audited_at"],
                )
                for _, row in op_df.iterrows()
            ]
            cur.executemany(
                """
                INSERT INTO stock_opname (item_id, system_stock, actual_stock, difference, reason, audited_at)
                VALUES (%s, %s, %s, %s, %s, %s);
                """,
                op_params,
            )

            # 5. Insert initial ai_predictions_log (batch)
            ai_params = [
                (
                    sku_to_id[p["sku"]],
                    p["predicted_status"],
                    p["avg_daily_out_7d"],
                    p["avg_daily_out_30d"],
                    p["days_of_supply"],
                    p["pct_of_min_stock"],
                    p["model_name"],
                    p["confidence"],
                    p["reason_text"],
                    p["recommendation_text"],
                    ai_summary,
                    "seed_initial",
                    batch_id,
                )
                for p in preds
            ]
            cur.executemany(
                """
                INSERT INTO ai_predictions_log (
                  item_id, predicted_status, avg_daily_out_7d, avg_daily_out_30d,
                  days_of_supply, pct_of_min_stock, model_name, confidence,
                  reason_text, recommendation_text, ai_summary, summary_source, analysis_batch_id
                ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s);
                """,
                ai_params,
            )
        conn.commit()

    print(
        f"Seeding PostgreSQL Neon BERHASIL: "
        f"items={len(items_df)}, packaging_map={len(pkg_df)}, movements={len(mov_df)}, "
        f"opnames={len(op_df)}, ai_predictions_log={len(preds)}."
    )


def main() -> None:
    try:
        from dotenv import load_dotenv
    except ImportError:
        load_dotenv = None

    if load_dotenv is not None:
        load_dotenv(PROJECT_ROOT / ".env")
    parser = argparse.ArgumentParser(description="Seed PostgreSQL Neon dengan data bersih di data/processed/.")
    parser.add_argument("--db-url", type=str, default=os.getenv("DATABASE_URL", ""), help="Connection string Neon (default dari .env).")
    parser.add_argument("--dry-run", action="store_true", help="Validasi CSV dan tampilkan preview metrik tanpa menulis ke Neon.")
    parser.add_argument("--reset", action="store_true", help="Truncate 5 tabel sebelum mengisi ulang data bersih.")
    parser.add_argument("--apply-schema", action="store_true", help="Jalankan ulang database/schema.sql sebelum seeding.")
    args = parser.parse_args()

    items_df = pd.read_csv(DATA_PROCESSED_DIR / "items.csv")
    pkg_df = pd.read_csv(DATA_PROCESSED_DIR / "product_packaging_map.csv")
    mov_df = pd.read_csv(DATA_PROCESSED_DIR / "stock_movements.csv")
    op_df = pd.read_csv(DATA_PROCESSED_DIR / "stock_opname.csv")
    preds, ai_summary = compute_initial_predictions(items_df, pkg_df, mov_df)

    if args.dry_run:
        print("=== DRY-RUN SEEDING & PREVIEW METRIK NEON ===")
        print(f"Sumber CSV : {DATA_PROCESSED_DIR}")
        print(f"Baris      : items={len(items_df)}, map={len(pkg_df)}, movements={len(mov_df)}, opnames={len(op_df)}, ai_logs={len(preds)}")
        print(f"AI Summary : {ai_summary}\n")
        for p in preds:
            print(
                f"  {p['sku']:6s} | {p['name']:14s} | stok={p['current_stock']:3d}/{p['min_stock']:2d} "
                f"({p['pct_of_min_stock']:5.1f}%) | avg30d={p['avg_daily_out_30d']:4.2f}/hr | "
                f"dos={p['days_of_supply']:4.1f}hr | {p['predicted_status']}"
            )
        return

    if not args.db_url or "USER:PASSWORD@HOST" in args.db_url:
        raise SystemExit(
            "DATABASE_URL belum diatur di .env atau --db-url. Jalankan --dry-run untuk preview lokal atau isi .env terlebih dahulu."
        )

    seed_postgres(args.db_url, reset=args.reset, apply_schema=args.apply_schema)


if __name__ == "__main__":
    main()
