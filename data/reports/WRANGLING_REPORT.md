# Laporan Data Wrangling (Assessing & Cleaning) — Firaza (`A26-CS313`)

- Waktu Eksekusi: `2026-12-09T16:19:09.712640`
- Rentang Hari Bersih (`stock_movements`): **730 hari** (`2024-12-10` s.d. `2026-12-09`)
- Kanal Tervalidasi: `Shopee, Supplier, TikTok Shop, Website, WhatsApp`

## 1. Ringkasan Sebelum vs Sesudah Cleaning

| Tabel | Baris Mentah | Baris Bersih | Baris Ditolak/Dihapus |
| :--- | :---: | :---: | :---: |
| `items` | 11 | 8 | 3 |
| `product_packaging_map` | 4 | 4 | 0 |
| `stock_movements` | 15778 | 15770 | 8 |
| `stock_opname` | 28 | 26 | 2 |

## 2. Temuan Assessing & Penanganan Anomali

```json
{
  "items": {
    "raw_rows": 11,
    "duplicate_normalized_sku": 1,
    "whitespace_or_casing_sku": 1,
    "negative_min_stock": 1,
    "negative_initial_stock": 0,
    "negative_unit_price": 1,
    "invalid_category": 0
  },
  "product_packaging_map": {
    "raw_rows": 4,
    "non_positive_qty_per_unit": 0,
    "self_reference_rows": 0
  },
  "stock_movements": {
    "raw_rows": 15778,
    "whitespace_or_casing_issues": 3,
    "non_positive_quantity": 2,
    "invalid_movement_type": 1,
    "blank_channel": 1,
    "orphan_item_sku": 1,
    "missing_or_invalid_timestamp": 1,
    "negative_price": 1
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
| `items` | 10 | `BJ-998` | negative_unit_price |
| `stock_movements` | 15770 | `BK-001` | non_positive_quantity |
| `stock_movements` | 15771 | `BK-002` | non_positive_quantity |
| `stock_movements` | 15772 | `BJ-001` | blank_channel |
| `stock_movements` | 15773 | `BJ-002` | invalid_movement_type:Adjustment |
| `stock_movements` | 15774 | `UNKNOWN-99` | orphan_sku |
| `stock_movements` | 15776 | `BJ-004` | missing_or_invalid_timestamp |
| `stock_movements` | 15777 | `BJ-001` | negative_price |
| `stock_opname` | 26 | `BJ-001` | blank_reason |
| `stock_opname` | 27 | `BJ-003` | difference_formula_mismatch |
| `stock_movements` | 15775 | `BK-001` | stock_out_exceeds_available (qty=999 > stock=12) |

## 4. Verifikasi Invarian Stok (`current_stock == initial + IN - OUT + opname_diff`)

- Total item selisih akuntansi != 0: **0**
