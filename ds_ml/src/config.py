"""Konfigurasi bersama & konstanta domain Firaza (A26-CS313)."""

from pathlib import Path
from zoneinfo import ZoneInfo

WIB_TZ = ZoneInfo("Asia/Jakarta")

PROJECT_ROOT = Path(__file__).resolve().parents[2]
DS_ML_DIR = Path(__file__).resolve().parents[1]
SCHEMA_PATH = PROJECT_ROOT / "database" / "schema.sql"
VERIFY_SQL_PATH = PROJECT_ROOT / "database" / "verify_schema.sql"
DATA_RAW_DIR = PROJECT_ROOT / "data" / "raw"
DATA_PROCESSED_DIR = PROJECT_ROOT / "data" / "processed"
REPORTS_DIR = PROJECT_ROOT / "data" / "reports"
ML_REPORTS_DIR = DS_ML_DIR / "reports"
ML_MODELS_DIR = DS_ML_DIR / "models"

VALID_CATEGORIES = ("Barang Jadi", "Bahan Kemasan")
VALID_MOVEMENT_TYPES = ("Stock-In", "Stock-Out")
VALID_CHANNELS = ("Supplier", "Shopee", "TikTok Shop", "Website", "WhatsApp")
SALES_CHANNELS = ("Shopee", "TikTok Shop", "Website", "WhatsApp")
SALES_CHANNEL_WEIGHTS = (0.45, 0.30, 0.10, 0.15)  # WhatsApp = pesanan jumlah besar

RNG_SEED = 20260313
MIN_SIMULATION_DAYS = 35
DEFAULT_SIMULATION_DAYS = 730  # 2 tahun (8 SKU Figma x 730 hari, ~701 hari full 30d snapshot)


def compute_pct_of_min(current_stock: int, min_stock: int) -> float:
    """Persentase stok terhadap batas minimum (aman dari pembagian nol)."""
    if min_stock <= 0:
        return 100.0 if current_stock > 0 else 0.0
    return round((current_stock / min_stock) * 100.0, 1)


def compute_days_of_supply(current_stock: int, avg_daily_out_30d: float) -> float:
    """Estimasi hari habis berbasis laju keluar rata-rata 30 hari (cap 99.0 jika laju 0)."""
    if avg_daily_out_30d <= 0:
        return 99.0
    return round(current_stock / avg_daily_out_30d, 1)


def assign_priority_label(current_stock: int, pct_of_min: float, days_of_supply: float) -> str:
    """Aturan pelabelan 3 kelas selaras ambang dashboard Figma FS."""
    if current_stock == 0 or pct_of_min < 100.0 or days_of_supply <= 3.0:
        return "Restock Priority"
    if pct_of_min <= 125.0 or days_of_supply <= 7.0:
        return "Need Attention"
    return "Safe"
