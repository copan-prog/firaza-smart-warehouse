-- ============================================================================
-- Skrip Verifikasi Skema, KPI, dan Konsistensi Data PostgreSQL (Neon)
-- Jalankan di Neon SQL Editor setelah schema.sql (dan nanti setelah seeding).
-- ============================================================================

-- 1. Verifikasi tepat 5 tabel inti tersedia
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_type = 'BASE TABLE'
ORDER BY table_name;

-- 2. Verifikasi 2 helper views tersedia
SELECT table_name AS view_name
FROM information_schema.views
WHERE table_schema = 'public'
ORDER BY table_name;

-- 3. Verifikasi tidak ada duplikat SKU aktif
SELECT UPPER(btrim(sku)) AS normalized_sku, COUNT(*) AS cnt
FROM items
WHERE is_active = TRUE
GROUP BY UPPER(btrim(sku))
HAVING COUNT(*) > 1;

-- 4. Verifikasi Invarian Akuntansi Stok per Item:
--    current_stock == initial_stock + total_in - total_out + total_opname_diff
WITH mov AS (
  SELECT
    item_id,
    COALESCE(SUM(CASE WHEN movement_type = 'Stock-In' THEN quantity ELSE 0 END), 0) AS total_in,
    COALESCE(SUM(CASE WHEN movement_type = 'Stock-Out' THEN quantity ELSE 0 END), 0) AS total_out
  FROM stock_movements
  GROUP BY item_id
),
opn AS (
  SELECT
    item_id,
    COALESCE(SUM(difference), 0) AS total_opname_diff
  FROM stock_opname
  GROUP BY item_id
)
SELECT
  i.id,
  i.sku,
  i.name,
  i.initial_stock,
  COALESCE(m.total_in, 0) AS total_in,
  COALESCE(m.total_out, 0) AS total_out,
  COALESCE(o.total_opname_diff, 0) AS total_opname_diff,
  (i.initial_stock + COALESCE(m.total_in, 0) - COALESCE(m.total_out, 0) + COALESCE(o.total_opname_diff, 0)) AS expected_stock,
  i.current_stock,
  (i.current_stock - (i.initial_stock + COALESCE(m.total_in, 0) - COALESCE(m.total_out, 0) + COALESCE(o.total_opname_diff, 0))) AS discrepancy
FROM items i
LEFT JOIN mov m ON m.item_id = i.id
LEFT JOIN opn o ON o.item_id = i.id
WHERE i.is_active = TRUE
ORDER BY i.id;

-- 5. Cek Bottleneck Kemasan sesuai rumus Figma
SELECT * FROM v_packaging_bottleneck ORDER BY finished_item_id;

-- 6. Cek Fitur Live 7/30 Hari (WIB)
SELECT * FROM v_item_features_live ORDER BY item_id;

-- 7. Cek Ringkasan Supplier & Nilai Harga Transaksi (Stock-In vs Stock-Out)
SELECT
  movement_type,
  COUNT(*) AS total_tx,
  SUM(quantity) AS total_units,
  COALESCE(SUM(total_price::BIGINT), 0) AS total_value_idr
FROM stock_movements
GROUP BY movement_type
ORDER BY movement_type;
