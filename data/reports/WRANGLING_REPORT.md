# Laporan Data Wrangling (Assessing & Cleaning) — Firaza (`A26-CS313`)

- Waktu Eksekusi: `2026-11-29T17:46:35.065788`
- Rentang Hari Bersih (`stock_movements`): **730 hari** (`2024-11-30` s.d. `2026-11-29`)
- Kanal Tervalidasi: `Shopee, Supplier, TikTok Shop, Website, WhatsApp`

## 1. Ringkasan Sebelum vs Sesudah Cleaning

| Tabel | Baris Mentah | Baris Bersih | Baris Ditolak/Dihapus |
| :--- | :---: | :---: | :---: |
| `items` | 10 | 8 | 2 |
| `product_packaging_map` | 4 | 4 | 0 |
| `stock_movements` | 15701 | 15694 | 7 |
| `stock_opname` | 28 | 26 | 2 |

## 2. Temuan Assessing & Penanganan Anomali

```json
{
  "items": {
    "raw_rows": 10,
    "duplicate_normalized_sku": 1,
    "whitespace_or_casing_sku": 1,
    "negative_min_stock": 1,
    "negative_initial_stock": 0,
    "invalid_category": 0
  },
  "product_packaging_map": {
    "raw_rows": 4,
    "non_positive_qty_per_unit": 0,
    "self_reference_rows": 0
  },
  "stock_movements": {
    "raw_rows": 15701,
    "whitespace_or_casing_issues": 3,
    "non_positive_quantity": 2,
    "invalid_movement_type": 1,
    "invalid_channel": 1,
    "orphan_item_sku": 1,
    "missing_or_invalid_timestamp": 1
  },
  "stock_opname": {
    "raw_rows": 28,
    "blank_reason": 1,
    "difference_formula_mismatch": 1,
    "orphan_item_sku": 0
  }
}
```

## 3. Daftar Baris Ditolak saat Cleaning

| Tabel | Indeks Mentah | SKU | Alasan Penolakan |
| :--- | :---: | :--- | :--- |
| `items` | 8 | `BJ-001` | duplicate_sku |
| `items` | 9 | `BJ-999` | negative_initial_or_min_stock |
| `stock_movements` | 15694 | `BK-001` | non_positive_quantity |
| `stock_movements` | 15695 | `BK-002` | non_positive_quantity |
| `stock_movements` | 15696 | `BJ-001` | invalid_channel:Tokopedia |
| `stock_movements` | 15697 | `BJ-002` | invalid_movement_type:Adjustment |
| `stock_movements` | 15698 | `UNKNOWN-99` | orphan_sku |
| `stock_movements` | 15700 | `BJ-004` | missing_or_invalid_timestamp |
| `stock_opname` | 26 | `BJ-001` | blank_reason |
| `stock_opname` | 27 | `BJ-003` | difference_formula_mismatch |
| `stock_movements` | 15699 | `BK-001` | stock_out_exceeds_available (qty=999 > stock=12) |

## 4. Verifikasi Invarian Stok (`current_stock == initial + IN - OUT + opname_diff`)

- Total item selisih akuntansi != 0: **0**
