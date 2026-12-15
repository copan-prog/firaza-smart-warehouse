"""
Skrip Tahap 1.3: Terapkan DDL (opsional --apply-schema) & Verifikasi Koneksi Neon PostgreSQL.
Tidak mencetak password atau DATABASE_URL penuh ke terminal demi keamanan Playbook ASAH.
"""

from __future__ import annotations

import argparse
import os
from pathlib import Path

import psycopg
from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parents[2]
ENV_PATH = PROJECT_ROOT / ".env"
SCHEMA_PATH = PROJECT_ROOT / "database" / "schema.sql"

EXPECTED_TABLES = [
    "ai_predictions_log",
    "items",
    "product_packaging_map",
    "stock_movements",
    "stock_opname",
]
EXPECTED_VIEWS = [
    "v_item_features_live",
    "v_packaging_bottleneck",
]


def load_database_url(cli_url: str) -> str:
    """Ambil DATABASE_URL dari argumen CLI atau file .env lokal."""
    load_dotenv(ENV_PATH)
    url = (cli_url or os.getenv("DATABASE_URL", "")).strip()
    if not url or "USER:PASSWORD@HOST" in url:
        raise SystemExit(
            f"DATABASE_URL belum diatur.\n"
            f"1. Pastikan file {ENV_PATH} sudah dibuat (salin dari .env.example).\n"
            f"2. Isi DATABASE_URL dengan connection string dari Neon Console (tombol Connect)."
        )
    return url


def test_constraints_with_rollback(cur: psycopg.Cursor) -> int:
    """Uji bahwa CHECK constraint PostgreSQL menolak data cacat tanpa meninggalkan baris uji."""
    checks = [
        (
            "min_stock_negative",
            "INSERT INTO items (sku, name, category, min_stock) VALUES ('__TEST__', 'Uji', 'Barang Jadi', -5);",
        ),
        (
            "invalid_category",
            "INSERT INTO items (sku, name, category) VALUES ('__TEST__', 'Uji', 'Kategori Salah');",
        ),
        (
            "blank_sku",
            "INSERT INTO items (sku, name, category) VALUES ('   ', 'Uji', 'Barang Jadi');",
        ),
    ]
    passed = 0
    for name, sql in checks:
        cur.execute("SAVEPOINT sp_chk;")
        rejected = False
        try:
            cur.execute(sql)
        except psycopg.Error:
            rejected = True
        finally:
            cur.execute("ROLLBACK TO SAVEPOINT sp_chk;")
            cur.execute("RELEASE SAVEPOINT sp_chk;")
        if not rejected:
            raise AssertionError(f"Constraint DB gagal menolak kasus uji: {name}")
        passed += 1
    return passed


def main() -> None:
    parser = argparse.ArgumentParser(description="Apply schema.sql (opsional) dan verifikasi koneksi Neon.")
    parser.add_argument("--apply-schema", action="store_true", help="Jalankan database/schema.sql ke Neon sebelum verifikasi.")
    parser.add_argument("--db-url", type=str, default="", help="Override DATABASE_URL (opsional).")
    args = parser.parse_args()

    db_url = load_database_url(args.db_url)

    with psycopg.connect(db_url) as conn:
        with conn.cursor() as cur:
            if args.apply_schema:
                cur.execute(SCHEMA_PATH.read_text(encoding="utf-8"))
                conn.commit()
                print(f"DDL berhasil diterapkan dari: {SCHEMA_PATH.name}")

            cur.execute("SELECT current_database(), current_user, version();")
            db_name, db_user, pg_ver = cur.fetchone()

            cur.execute(
                """
                SELECT table_name FROM information_schema.tables
                WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
                ORDER BY table_name;
                """
            )
            tables = [r[0] for r in cur.fetchall()]

            cur.execute(
                """
                SELECT table_name FROM information_schema.views
                WHERE table_schema = 'public'
                ORDER BY table_name;
                """
            )
            views = [r[0] for r in cur.fetchall()]

            assert tables == EXPECTED_TABLES, (
                f"Daftar tabel tidak sesuai.\n  Ditemukan: {tables}\n  Harapan  : {EXPECTED_TABLES}\n"
                "Jalankan ulang dengan --apply-schema atau eksekusi database/schema.sql di Neon SQL Editor."
            )
            assert views == EXPECTED_VIEWS, f"Daftar view tidak sesuai: {views}"

            passed_checks = test_constraints_with_rollback(cur)
        conn.rollback()

    print("KONEKSI NEON TERVERIFIKASI:")
    print(f"  Database   : {db_name} (user: {db_user})")
    print(f"  PostgreSQL : {pg_ver.split(',')[0]}")
    print(f"  5 Tabel    : {', '.join(tables)}")
    print(f"  2 Views    : {', '.join(views)}")
    print(f"  Uji Tolak  : {passed_checks}/3 constraint CHECK berhasil menolak input cacat")


if __name__ == "__main__":
    main()
