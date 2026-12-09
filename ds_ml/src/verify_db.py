"""
Suite Verifikasi Integritas Database & Data Bersih - Firaza (A26-CS313).

Menjalankan verifikasi offline terhadap data/processed/ dan database/schema.sql,
serta (tanpa --offline) memverifikasi isi live PostgreSQL Neon + uji penolakan
7 skenario anomali constraint menggunakan SAVEPOINT rollback.
"""

from __future__ import annotations

import argparse
import os

import pandas as pd
import psycopg
from dotenv import load_dotenv

from config import DATA_PROCESSED_DIR, MIN_SIMULATION_DAYS, PROJECT_ROOT, SCHEMA_PATH, VALID_CHANNELS
from seed_neon import compute_initial_predictions
from wrangling_clean import compute_accounting_audit


def verify_offline() -> tuple[int, int, int, int]:
    items_df = pd.read_csv(DATA_PROCESSED_DIR / "items.csv")
    pkg_df = pd.read_csv(DATA_PROCESSED_DIR / "product_packaging_map.csv")
    mov_df = pd.read_csv(DATA_PROCESSED_DIR / "stock_movements.csv")
    op_df = pd.read_csv(DATA_PROCESSED_DIR / "stock_opname.csv")

    assert len(items_df) == 8, f"Harus 8 SKU sesuai Figma, didapat {len(items_df)}"
    assert items_df["sku"].str.strip().str.upper().is_unique, "Ditemukan duplikat SKU!"
    assert (items_df["min_stock"] >= 0).all() and (items_df["current_stock"] >= 0).all()
    assert {"supplier_name", "unit_price"}.issubset(items_df.columns), "Kolom supplier_name/unit_price belum ada di items.csv!"
    assert (items_df["unit_price"] >= 0).all(), "Terdapat unit_price < 0 pada items!"
    assert (mov_df["quantity"] > 0).all(), "Terdapat quantity <= 0!"
    assert {"counterparty", "unit_price", "total_price"}.issubset(mov_df.columns), "Kolom counterparty/harga belum ada di stock_movements.csv!"
    assert (mov_df["unit_price"] >= 0).all() and (mov_df["total_price"] >= 0).all(), "Terdapat harga transaksi < 0!"
    assert (mov_df["channel"].astype(str).str.strip() != "").all(), "Terdapat channel kosong!"
    assert set(VALID_CHANNELS).issubset(set(mov_df["channel"].unique())), f"Kanal dasar simulasi belum lengkap: {mov_df['channel'].unique()}"
    assert (op_df["reason"].astype(str).str.strip() != "").all(), "Terdapat alasan opname kosong!"
    assert ((op_df["actual_stock"] - op_df["system_stock"]) == op_df["difference"]).all(), "Rumus difference opname salah!"

    mov_dates = pd.to_datetime(mov_df["created_at"]).dt.date
    span_days = int((mov_dates.max() - mov_dates.min()).days + 1)
    assert span_days >= MIN_SIMULATION_DAYS, f"Rentang transaksi harus >= {MIN_SIMULATION_DAYS} hari, didapat {span_days}"

    audit_df = compute_accounting_audit(items_df, mov_df, op_df)
    discrepancies = int((audit_df["discrepancy"] != 0).sum())
    assert discrepancies == 0, f"Ketidakcocokan akuntansi stok ditemukan pada {discrepancies} item!"

    preds, _ = compute_initial_predictions(items_df, pkg_df, mov_df)
    counts = pd.Series([p["predicted_status"] for p in preds]).value_counts().to_dict()
    assert counts.get("Restock Priority", 0) == 3, f"Expected 3 Restock Priority, got {counts}"
    assert counts.get("Need Attention", 0) == 2, f"Expected 2 Need Attention, got {counts}"
    assert counts.get("Safe", 0) == 3, f"Expected 3 Safe, got {counts}"

    schema_sql = SCHEMA_PATH.read_text(encoding="utf-8")
    for tbl in ("items", "product_packaging_map", "stock_movements", "stock_opname", "ai_predictions_log"):
        assert f"CREATE TABLE IF NOT EXISTS {tbl}" in schema_sql, f"Tabel {tbl} tidak ditemukan di schema.sql"

    print(
        f"OFFLINE VERIFY PASSED: {len(items_df)} SKU, {len(pkg_df)} packaging_map, "
        f"{len(mov_df)} movements ({span_days} days, 5 channels), {len(op_df)} opnames, "
        f"status={counts}, 0 discrepancies."
    )
    return len(items_df), len(pkg_df), len(mov_df), len(op_df)


def verify_postgres_live(db_url: str, expected_counts: tuple[int, int, int, int]) -> None:
    exp_items, exp_pkg, exp_mov, exp_op = expected_counts

    with psycopg.connect(db_url) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT table_name FROM information_schema.tables
                WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
                ORDER BY table_name;
                """
            )
            tables = [r[0] for r in cur.fetchall()]
            expected_tables = ["ai_predictions_log", "items", "product_packaging_map", "stock_movements", "stock_opname"]
            assert tables == expected_tables, f"Tabel tidak cocok: {tables}"

            # Cek jumlah baris di 5 tabel Neon
            counts = {}
            for tbl in ("items", "product_packaging_map", "stock_movements", "stock_opname", "ai_predictions_log"):
                cur.execute(f"SELECT COUNT(*) FROM {tbl};")
                counts[tbl] = int(cur.fetchone()[0])

            assert counts["items"] == exp_items, f"items count {counts['items']} != {exp_items}"
            assert counts["product_packaging_map"] == exp_pkg, f"map count {counts['product_packaging_map']} != {exp_pkg}"
            assert counts["stock_movements"] == exp_mov, f"movements count {counts['stock_movements']} != {exp_mov}"
            assert counts["stock_opname"] == exp_op, f"opname count {counts['stock_opname']} != {exp_op}"
            assert counts["ai_predictions_log"] >= exp_items, f"ai_predictions_log belum terisi: {counts['ai_predictions_log']}"

            # Cek KPI bottleneck dari view
            cur.execute("SELECT COUNT(*) FROM v_packaging_bottleneck WHERE is_bottleneck = TRUE;")
            bn_cnt = int(cur.fetchone()[0])
            assert bn_cnt == 2, f"Expected 2 bottleneck products, got {bn_cnt}"

            # Cek invarian akuntansi stok langsung di PostgreSQL
            cur.execute(
                """
                WITH mov AS (
                  SELECT item_id,
                    COALESCE(SUM(CASE WHEN movement_type='Stock-In' THEN quantity ELSE 0 END),0) AS tin,
                    COALESCE(SUM(CASE WHEN movement_type='Stock-Out' THEN quantity ELSE 0 END),0) AS tout
                  FROM stock_movements GROUP BY item_id
                ), opn AS (
                  SELECT item_id, COALESCE(SUM(difference),0) AS tdiff FROM stock_opname GROUP BY item_id
                )
                SELECT COUNT(*) FROM items i
                LEFT JOIN mov m ON m.item_id = i.id
                LEFT JOIN opn o ON o.item_id = i.id
                WHERE i.is_active = TRUE
                  AND i.current_stock <> (i.initial_stock + COALESCE(m.tin,0) - COALESCE(m.tout,0) + COALESCE(o.tdiff,0));
                """
            )
            bad_inv = int(cur.fetchone()[0])
            assert bad_inv == 0, f"Terdapat {bad_inv} item gagal invarian akuntansi di Neon!"

            # Ambil 1 id item aktif valid untuk uji FK & constraint via SAVEPOINT
            cur.execute("SELECT id FROM items WHERE is_active = TRUE ORDER BY id LIMIT 1;")
            sample_item_id = int(cur.fetchone()[0])

            negative_tests = [
                ("min_stock_negative", "INSERT INTO items (sku, name, category, min_stock) VALUES ('TEST-NEG', 'Test', 'Barang Jadi', -5);"),
                ("duplicate_active_sku", "INSERT INTO items (sku, name, category) VALUES ('bj-001', 'Dup', 'Barang Jadi');"),
                ("quantity_zero", f"INSERT INTO stock_movements (item_id, movement_type, quantity, channel, resulting_stock) VALUES ({sample_item_id}, 'Stock-Out', 0, 'Shopee', 10);"),
                ("blank_channel", f"INSERT INTO stock_movements (item_id, movement_type, quantity, channel, resulting_stock) VALUES ({sample_item_id}, 'Stock-Out', 1, '   ', 10);"),
                ("blank_opname_reason", f"INSERT INTO stock_opname (item_id, system_stock, actual_stock, difference, reason) VALUES ({sample_item_id}, 10, 8, -2, '   ');"),
                ("wrong_opname_diff", f"INSERT INTO stock_opname (item_id, system_stock, actual_stock, difference, reason) VALUES ({sample_item_id}, 10, 8, 99, 'Salah hitung');"),
                ("orphan_item_fk", "INSERT INTO stock_movements (item_id, movement_type, quantity, channel, resulting_stock) VALUES (999999, 'Stock-Out', 1, 'Shopee', 0);"),
                ("negative_item_unit_price", "INSERT INTO items (sku, name, category, unit_price) VALUES ('TEST-NEG-P', 'Test', 'Barang Jadi', -1000);"),
                ("negative_movement_total_price", f"INSERT INTO stock_movements (item_id, movement_type, quantity, channel, unit_price, total_price, resulting_stock) VALUES ({sample_item_id}, 'Stock-Out', 1, 'Shopee', 1000, -1000, 10);"),
            ]
            for test_name, sql in negative_tests:
                cur.execute("SAVEPOINT sp_test;")
                rejected = False
                try:
                    cur.execute(sql)
                except psycopg.Error:
                    rejected = True
                finally:
                    cur.execute("ROLLBACK TO SAVEPOINT sp_test;")
                    cur.execute("RELEASE SAVEPOINT sp_test;")
                assert rejected, f"Constraint PostgreSQL GAGAL menolak anomali: {test_name}"

            # Uji positif: pastikan ketikan bebas channel baru (saran FS) DITERIMA oleh PostgreSQL Neon
            for custom_ch in ("Toko ABC", "Aldi Irawan (WhatsApp)"):
                cur.execute("SAVEPOINT sp_custom_ch;")
                cur.execute(
                    f"INSERT INTO stock_movements (item_id, movement_type, quantity, channel, resulting_stock) VALUES ({sample_item_id}, 'Stock-Out', 1, %s, 10);",
                    (custom_ch,),
                )
                cur.execute("ROLLBACK TO SAVEPOINT sp_custom_ch;")
                cur.execute("RELEASE SAVEPOINT sp_custom_ch;")

        conn.rollback()

    print(
        f"LIVE NEON VERIFY PASSED: counts={counts}, bottleneck={bn_cnt}, "
        f"0 discrepancies, {len(negative_tests)}/{len(negative_tests)} anomaly constraints rejected cleanly, custom channels accepted."
    )


def main() -> None:
    load_dotenv(PROJECT_ROOT / ".env")
    parser = argparse.ArgumentParser(description="Verifikasi integritas data lokal & PostgreSQL Neon.")
    parser.add_argument("--offline", action="store_true", help="Jalankan verifikasi lokal CSV + schema.sql saja.")
    parser.add_argument("--db-url", type=str, default=os.getenv("DATABASE_URL", ""), help="Connection string PostgreSQL Neon.")
    args = parser.parse_args()

    expected_counts = verify_offline()
    if not args.offline:
        if not args.db_url or "USER:PASSWORD@HOST" in args.db_url:
            raise SystemExit("DATABASE_URL belum diatur. Gunakan --offline untuk verifikasi lokal tanpa koneksi Neon.")
        verify_postgres_live(args.db_url, expected_counts)


if __name__ == "__main__":
    main()
