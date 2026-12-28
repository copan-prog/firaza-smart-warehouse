import { query } from '../config/db.js';
import { env, isGeminiConfigured } from '../config/env.js';
import {
  STOCK_STATUS,
  computeFallbackStatus,
  formatMetricNumber,
} from '../utils/status.js';

const DEFAULT_MIN_ORDER_QTY = 10;
const MAX_LIST_ITEMS = 6;
const SPIKE_RATIO_THRESHOLD = 1.2;
const GEMINI_TIMEOUT_MS = 7500;
const MAX_GEMINI_HISTORY_TURNS = 6;

function formatIdr(amount) {
  const value = Math.round(Number(amount) || 0);
  return `Rp ${value.toLocaleString('id-ID')}`;
}

function formatDaysLabel(currentStock, avgDailyOut30d, daysOfSupply) {
  if (currentStock === 0) return '0 hari (habis)';
  if (avgDailyOut30d <= 0) return 'belum ada laju keluar 30 hari';
  return `~${Math.max(1, Math.round(Number(daysOfSupply) || 0))} hari`;
}

function normalizeText(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function matchesAny(text, keywords) {
  return keywords.some((keyword) => text.includes(keyword));
}

function computeSuggestedOrderQty(item) {
  const activeRate = item.avg_daily_out_7d > 0 ? item.avg_daily_out_7d : item.avg_daily_out_30d;
  const targetStock = Math.max(
    Math.ceil(item.min_stock * 1.5),
    Math.ceil(item.min_stock + activeRate * 7),
    item.min_stock || DEFAULT_MIN_ORDER_QTY,
  );
  return Math.max(1, targetStock - item.current_stock);
}

async function loadLiveWarehouseContext() {
  const [
    featuresRes,
    bottleneckRes,
    latestAiRes,
    movementAggRes,
    channelAggRes,
    recentOutRes,
    opnameRes,
    skuStatsRes,
    packagingMapRes,
    monthlyTrendRes,
    calendarPatternRes,
    opnameStatsRes,
    outlierOutRes,
  ] = await Promise.all([
    query(`
      SELECT
        f.item_id,
        f.sku,
        f.name,
        f.category,
        f.unit,
        f.current_stock,
        f.min_stock,
        f.pct_of_min_stock,
        f.avg_daily_out_7d,
        f.avg_daily_out_30d,
        f.days_of_supply,
        f.is_packaging,
        i.supplier_name,
        i.unit_price
      FROM v_item_features_live f
      JOIN items i ON i.id = f.item_id
      ORDER BY f.item_id ASC
    `),
    query(`
      SELECT
        b.finished_item_id,
        b.finished_sku,
        b.finished_name,
        b.finished_stock,
        b.finished_unit,
        b.packaging_capacity,
        b.max_packets,
        b.is_bottleneck
      FROM v_packaging_bottleneck b
      ORDER BY b.is_bottleneck DESC, b.packaging_capacity ASC, b.finished_item_id ASC
    `),
    query(`
      SELECT DISTINCT ON (item_id)
        item_id,
        predicted_status,
        model_name,
        confidence,
        reason_text,
        recommendation_text,
        created_at
      FROM ai_predictions_log
      ORDER BY item_id, created_at DESC, id DESC
    `),
    query(`
      SELECT
        movement_type,
        COUNT(*)::INTEGER AS tx_count,
        COALESCE(SUM(quantity), 0)::INTEGER AS total_qty,
        COALESCE(SUM(total_price), 0)::BIGINT AS total_value,
        ROUND(COALESCE(AVG(quantity), 0)::NUMERIC, 2)::DOUBLE PRECISION AS avg_qty,
        ROUND(COALESCE(AVG(total_price), 0)::NUMERIC, 0)::BIGINT AS avg_value
      FROM stock_movements
      WHERE (created_at AT TIME ZONE 'Asia/Jakarta')::DATE >=
            ((NOW() AT TIME ZONE 'Asia/Jakarta')::DATE - 29)
      GROUP BY movement_type
    `),
    query(`
      SELECT
        channel,
        COUNT(*)::INTEGER AS tx_count,
        COALESCE(SUM(quantity), 0)::INTEGER AS total_qty,
        ROUND(COALESCE(AVG(quantity), 0)::NUMERIC, 2)::DOUBLE PRECISION AS avg_qty,
        COALESCE(MAX(quantity), 0)::INTEGER AS max_qty,
        COALESCE(SUM(total_price), 0)::BIGINT AS total_value
      FROM stock_movements
      WHERE movement_type = 'Stock-Out'
        AND (created_at AT TIME ZONE 'Asia/Jakarta')::DATE >=
            ((NOW() AT TIME ZONE 'Asia/Jakarta')::DATE - 29)
      GROUP BY channel
      ORDER BY total_qty DESC
      LIMIT 5
    `),
    query(`
      SELECT
        m.movement_type,
        m.quantity,
        m.channel,
        m.created_at,
        i.name AS item_name,
        i.sku AS item_sku,
        i.unit AS item_unit
      FROM stock_movements m
      JOIN items i ON i.id = m.item_id
      WHERE m.movement_type = 'Stock-Out'
      ORDER BY m.created_at DESC, m.id DESC
      LIMIT 5
    `),
    query(`
      SELECT
        o.system_stock,
        o.actual_stock,
        o.difference,
        o.reason,
        o.audited_at,
        i.name AS item_name,
        i.sku AS item_sku,
        i.unit AS item_unit
      FROM stock_opname o
      JOIN items i ON i.id = o.item_id
      ORDER BY o.audited_at DESC, o.id DESC
      LIMIT 5
    `),
    // No. 1 & 2: Akumulasi total (SUM) + statistik dasar (COUNT, AVG, MEDIAN, MIN, MAX, STDDEV) per SKU
    query(`
      WITH now_wib AS (
        SELECT
          (NOW() AT TIME ZONE 'Asia/Jakarta')::DATE AS today_wib,
          DATE_TRUNC('month', NOW() AT TIME ZONE 'Asia/Jakarta')::DATE AS month_start_wib
      )
      SELECT
        m.item_id,
        COALESCE(SUM(CASE WHEN m.movement_type = 'Stock-Out'
          AND (m.created_at AT TIME ZONE 'Asia/Jakarta')::DATE >= (SELECT today_wib - 6 FROM now_wib)
          THEN m.quantity ELSE 0 END), 0)::INTEGER AS total_out_7d,
        COALESCE(SUM(CASE WHEN m.movement_type = 'Stock-Out'
          AND (m.created_at AT TIME ZONE 'Asia/Jakarta')::DATE >= (SELECT today_wib - 29 FROM now_wib)
          THEN m.quantity ELSE 0 END), 0)::INTEGER AS total_out_30d,
        COALESCE(SUM(CASE WHEN m.movement_type = 'Stock-Out'
          AND (m.created_at AT TIME ZONE 'Asia/Jakarta')::DATE >= (SELECT month_start_wib FROM now_wib)
          THEN m.quantity ELSE 0 END), 0)::INTEGER AS total_out_this_month,
        COALESCE(SUM(CASE WHEN m.movement_type = 'Stock-Out'
          THEN m.quantity ELSE 0 END), 0)::INTEGER AS total_out_all,
        COALESCE(SUM(CASE WHEN m.movement_type = 'Stock-In'
          AND (m.created_at AT TIME ZONE 'Asia/Jakarta')::DATE >= (SELECT today_wib - 29 FROM now_wib)
          THEN m.quantity ELSE 0 END), 0)::INTEGER AS total_in_30d,
        COALESCE(SUM(CASE WHEN m.movement_type = 'Stock-In'
          THEN m.quantity ELSE 0 END), 0)::INTEGER AS total_in_all,
        COALESCE(SUM(CASE WHEN m.movement_type = 'Stock-Out'
          AND (m.created_at AT TIME ZONE 'Asia/Jakarta')::DATE >= (SELECT today_wib - 29 FROM now_wib)
          THEN m.total_price ELSE 0 END), 0)::BIGINT AS total_out_value_30d,
        COALESCE(SUM(CASE WHEN m.movement_type = 'Stock-In'
          AND (m.created_at AT TIME ZONE 'Asia/Jakarta')::DATE >= (SELECT today_wib - 29 FROM now_wib)
          THEN m.total_price ELSE 0 END), 0)::BIGINT AS total_in_value_30d,
        COUNT(*) FILTER (WHERE m.movement_type = 'Stock-Out')::INTEGER AS out_tx_count_all,
        COUNT(*) FILTER (
          WHERE m.movement_type = 'Stock-Out'
            AND (m.created_at AT TIME ZONE 'Asia/Jakarta')::DATE >= (SELECT today_wib - 29 FROM now_wib)
        )::INTEGER AS out_tx_count_30d,
        COUNT(DISTINCT (m.created_at AT TIME ZONE 'Asia/Jakarta')::DATE) FILTER (
          WHERE m.movement_type = 'Stock-Out'
            AND (m.created_at AT TIME ZONE 'Asia/Jakarta')::DATE >= (SELECT today_wib - 29 FROM now_wib)
        )::INTEGER AS active_out_days_30d,
        ROUND(COALESCE(AVG(m.quantity) FILTER (WHERE m.movement_type = 'Stock-Out'), 0)::NUMERIC, 2)::DOUBLE PRECISION AS avg_out_qty_per_tx,
        ROUND(COALESCE(
          PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY m.quantity) FILTER (WHERE m.movement_type = 'Stock-Out'),
          0
        )::NUMERIC, 2)::DOUBLE PRECISION AS median_out_qty_per_tx,
        COALESCE(MIN(m.quantity) FILTER (WHERE m.movement_type = 'Stock-Out'), 0)::INTEGER AS min_out_qty,
        COALESCE(MAX(m.quantity) FILTER (WHERE m.movement_type = 'Stock-Out'), 0)::INTEGER AS max_out_qty,
        ROUND(COALESCE(STDDEV_SAMP(m.quantity) FILTER (WHERE m.movement_type = 'Stock-Out'), 0)::NUMERIC, 2)::DOUBLE PRECISION AS stddev_out_qty,
        ROUND(COALESCE(AVG(m.total_price) FILTER (WHERE m.movement_type = 'Stock-Out' AND m.total_price > 0), 0)::NUMERIC, 0)::BIGINT AS avg_order_value
      FROM stock_movements m
      GROUP BY m.item_id
    `),
    // No. 3: Peta resep kemasan lengkap (product_packaging_map)
    query(`
      SELECT
        f.id AS finished_item_id,
        f.sku AS finished_sku,
        f.name AS finished_name,
        f.current_stock AS finished_stock,
        f.unit AS finished_unit,
        p.sku AS packaging_sku,
        p.name AS packaging_name,
        p.current_stock AS packaging_stock,
        p.unit AS packaging_unit,
        p.unit_price AS packaging_unit_price,
        m.qty_per_unit
      FROM product_packaging_map m
      JOIN items f ON f.id = m.finished_item_id AND f.is_active = TRUE
      JOIN items p ON p.id = m.packaging_item_id AND p.is_active = TRUE
      ORDER BY f.sku ASC, p.sku ASC
    `),
    // No. 4a: Tren bulanan 6 bulan terakhir
    query(`
      SELECT
        TO_CHAR(DATE_TRUNC('month', created_at AT TIME ZONE 'Asia/Jakarta'), 'YYYY-MM') AS month_key,
        COUNT(*) FILTER (WHERE movement_type = 'Stock-Out')::INTEGER AS out_tx_count,
        COALESCE(SUM(CASE WHEN movement_type = 'Stock-Out' THEN quantity ELSE 0 END), 0)::INTEGER AS out_qty,
        COALESCE(SUM(CASE WHEN movement_type = 'Stock-In' THEN quantity ELSE 0 END), 0)::INTEGER AS in_qty,
        COALESCE(SUM(CASE WHEN movement_type = 'Stock-Out' THEN total_price ELSE 0 END), 0)::BIGINT AS out_value,
        COALESCE(SUM(CASE WHEN movement_type = 'Stock-In' THEN total_price ELSE 0 END), 0)::BIGINT AS in_value
      FROM stock_movements
      GROUP BY month_key
      ORDER BY month_key DESC
      LIMIT 6
    `),
    // No. 4b: Statistik pola kalender (weekday vs weekend & periode gajian tgl 25-27)
    query(`
      WITH daily_out AS (
        SELECT
          (created_at AT TIME ZONE 'Asia/Jakarta')::DATE AS dt,
          SUM(quantity)::INTEGER AS day_out_qty
        FROM stock_movements
        WHERE movement_type = 'Stock-Out'
        GROUP BY dt
      )
      SELECT
        ROUND(COALESCE(AVG(day_out_qty) FILTER (WHERE EXTRACT(ISODOW FROM dt) IN (6, 7)), 0)::NUMERIC, 2)::DOUBLE PRECISION AS avg_weekend_daily_out,
        ROUND(COALESCE(AVG(day_out_qty) FILTER (WHERE EXTRACT(ISODOW FROM dt) NOT IN (6, 7)), 0)::NUMERIC, 2)::DOUBLE PRECISION AS avg_weekday_daily_out,
        ROUND(COALESCE(AVG(day_out_qty) FILTER (WHERE EXTRACT(DAY FROM dt) BETWEEN 25 AND 27), 0)::NUMERIC, 2)::DOUBLE PRECISION AS avg_payday_daily_out,
        ROUND(COALESCE(AVG(day_out_qty) FILTER (WHERE EXTRACT(DAY FROM dt) NOT BETWEEN 25 AND 27), 0)::NUMERIC, 2)::DOUBLE PRECISION AS avg_non_payday_daily_out
      FROM daily_out
    `),
    // No. 6: Rekap & statistik selisih/kerugian stock opname
    query(`
      SELECT
        COUNT(*)::INTEGER AS audit_count,
        COALESCE(SUM(o.difference), 0)::INTEGER AS net_diff,
        ROUND(COALESCE(AVG(o.difference), 0)::NUMERIC, 2)::DOUBLE PRECISION AS avg_diff,
        COALESCE(MIN(o.difference), 0)::INTEGER AS min_diff,
        COALESCE(MAX(o.difference), 0)::INTEGER AS max_diff,
        COALESCE(SUM(CASE WHEN o.difference < 0 THEN ABS(o.difference) ELSE 0 END), 0)::INTEGER AS total_deficit_qty,
        COALESCE(SUM(CASE WHEN o.difference > 0 THEN o.difference ELSE 0 END), 0)::INTEGER AS total_surplus_qty,
        COALESCE(SUM(CASE WHEN o.difference < 0 THEN ABS(o.difference) * i.unit_price ELSE 0 END), 0)::BIGINT AS total_loss_value
      FROM stock_opname o
      JOIN items i ON i.id = o.item_id
    `),
    // No. 7: Deteksi anomali / outlier transaksi Stock-Out (di atas AVG + 2*STDDEV per SKU, 60 hari terakhir)
    query(`
      WITH sku_dist AS (
        SELECT
          item_id,
          AVG(quantity)::DOUBLE PRECISION AS mean_qty,
          COALESCE(STDDEV_SAMP(quantity), 0)::DOUBLE PRECISION AS sd_qty
        FROM stock_movements
        WHERE movement_type = 'Stock-Out'
        GROUP BY item_id
      )
      SELECT
        (m.created_at AT TIME ZONE 'Asia/Jakarta')::DATE::TEXT AS tx_date,
        i.sku,
        i.name,
        m.quantity,
        i.unit,
        m.channel,
        ROUND(d.mean_qty::NUMERIC, 1)::DOUBLE PRECISION AS sku_avg_qty,
        ROUND((d.mean_qty + 2 * d.sd_qty)::NUMERIC, 1)::DOUBLE PRECISION AS threshold_qty
      FROM stock_movements m
      JOIN items i ON i.id = m.item_id
      JOIN sku_dist d ON d.item_id = m.item_id
      WHERE m.movement_type = 'Stock-Out'
        AND (m.created_at AT TIME ZONE 'Asia/Jakarta')::DATE >= ((NOW() AT TIME ZONE 'Asia/Jakarta')::DATE - 59)
        AND d.sd_qty > 0
        AND m.quantity > (d.mean_qty + 2 * d.sd_qty)
      ORDER BY m.created_at DESC, m.quantity DESC
      LIMIT 6
    `),
  ]);

  const aiByItemId = new Map(latestAiRes.rows.map((row) => [row.item_id, row]));
  const statsByItemId = new Map(skuStatsRes.rows.map((row) => [row.item_id, row]));

  const items = featuresRes.rows.map((row) => {
    const ai = aiByItemId.get(row.item_id) ?? null;
    const st = statsByItemId.get(row.item_id) ?? {};
    const status = ai?.predicted_status || computeFallbackStatus(row.current_stock, row.min_stock);
    const avg7 = Number(row.avg_daily_out_7d) || 0;
    const avg30 = Number(row.avg_daily_out_30d) || 0;
    const spikeRatio = avg30 > 0 ? avg7 / avg30 : 0;
    const currentStock = Number(row.current_stock) || 0;
    const unitPrice = Number(row.unit_price) || 0;

    return {
      id: row.item_id,
      sku: row.sku,
      name: row.name,
      category: row.category,
      unit: row.unit,
      current_stock: currentStock,
      min_stock: Number(row.min_stock) || 0,
      pct_of_min_stock: Number(row.pct_of_min_stock) || 0,
      avg_daily_out_7d: avg7,
      avg_daily_out_30d: avg30,
      days_of_supply: Number(row.days_of_supply) || 0,
      is_packaging: Number(row.is_packaging) === 1,
      supplier_name: row.supplier_name || '',
      unit_price: unitPrice,
      stock_value: currentStock * unitPrice,
      status,
      spike_ratio: spikeRatio,
      ai,
      totals: {
        out_7d: Number(st.total_out_7d) || 0,
        out_30d: Number(st.total_out_30d) || 0,
        out_this_month: Number(st.total_out_this_month) || 0,
        out_all: Number(st.total_out_all) || 0,
        in_30d: Number(st.total_in_30d) || 0,
        in_all: Number(st.total_in_all) || 0,
        out_value_30d: Number(st.total_out_value_30d) || 0,
        in_value_30d: Number(st.total_in_value_30d) || 0,
      },
      stats: {
        out_tx_count_all: Number(st.out_tx_count_all) || 0,
        out_tx_count_30d: Number(st.out_tx_count_30d) || 0,
        active_out_days_30d: Number(st.active_out_days_30d) || 0,
        avg_out_qty_per_tx: Number(st.avg_out_qty_per_tx) || 0,
        median_out_qty_per_tx: Number(st.median_out_qty_per_tx) || 0,
        min_out_qty: Number(st.min_out_qty) || 0,
        max_out_qty: Number(st.max_out_qty) || 0,
        stddev_out_qty: Number(st.stddev_out_qty) || 0,
        avg_order_value: Number(st.avg_order_value) || 0,
      },
    };
  });

  const restockItems = items
    .filter((item) => item.status === STOCK_STATUS.RESTOCK_PRIORITY)
    .sort((a, b) => a.pct_of_min_stock - b.pct_of_min_stock || a.current_stock - b.current_stock);
  const attentionItems = items
    .filter((item) => item.status === STOCK_STATUS.NEED_ATTENTION)
    .sort((a, b) => a.pct_of_min_stock - b.pct_of_min_stock);
  const safeItems = items.filter((item) => item.status === STOCK_STATUS.SAFE);
  const bottleneckItems = bottleneckRes.rows.filter((row) => row.is_bottleneck);

  const latestModelName = latestAiRes.rows[0]?.model_name ?? null;

  return {
    items,
    restockItems,
    attentionItems,
    safeItems,
    packagingSummary: bottleneckRes.rows,
    bottleneckItems,
    packagingMap: packagingMapRes.rows,
    movementAgg: movementAggRes.rows,
    channelAgg: channelAggRes.rows,
    monthlyTrend: monthlyTrendRes.rows,
    calendarPattern: calendarPatternRes.rows[0] ?? null,
    recentOut: recentOutRes.rows,
    recentOpnames: opnameRes.rows,
    opnameStats: opnameStatsRes.rows[0] ?? null,
    outlierOuts: outlierOutRes.rows,
    latestModelName,
  };
}

async function loadItemPackagingDetail(item) {
  if (item.is_packaging) {
    const { rows } = await query(
      `
      SELECT f.name, f.sku, f.current_stock, f.unit, m.qty_per_unit
      FROM product_packaging_map m
      JOIN items f ON f.id = m.finished_item_id AND f.is_active = TRUE
      WHERE m.packaging_item_id = $1
      ORDER BY f.name ASC
      `,
      [item.id],
    );
    if (rows.length === 0) {
      return `${item.name} belum terhubung ke Barang Jadi mana pun.`;
    }
    const list = rows.map((r) => `${r.name} (${r.sku})`).join(', ');
    return `Dipakai oleh Barang Jadi: ${list}.`;
  }

  const { rows } = await query(
    `
    SELECT p.name, p.sku, p.current_stock, p.unit, m.qty_per_unit
    FROM product_packaging_map m
    JOIN items p ON p.id = m.packaging_item_id AND p.is_active = TRUE
    WHERE m.finished_item_id = $1
    ORDER BY m.id ASC
    `,
    [item.id],
  );
  if (rows.length === 0) {
    return `${item.name} belum memiliki relasi bahan kemasan.`;
  }
  const components = rows.map((r) => {
    const possible = Math.floor(r.current_stock / r.qty_per_unit);
    return `${r.name} (${r.current_stock} ${r.unit}, maks ${possible} paket)`;
  });
  return `Komponen kemasan: ${components.join('; ')}.`;
}

function findMentionedItems(queryText, items) {
  return items.filter((item) => {
    const skuLower = item.sku.toLowerCase();
    const nameLower = item.name.toLowerCase();
    return queryText.includes(skuLower) || queryText.includes(nameLower);
  });
}

function buildSourceTag(ctx) {
  return ctx.latestModelName
    ? `Sumber: data live PostgreSQL Neon + prediksi ${ctx.latestModelName}.`
    : 'Sumber: data live PostgreSQL Neon (aturan batas minimum).';
}

function buildSupplierDraftReply(ctx, prefix) {
  const urgentItems = ctx.restockItems.length > 0 ? ctx.restockItems : ctx.attentionItems;
  if (urgentItems.length === 0) {
    return `${prefix}Saat ini seluruh ${ctx.items.length} item aktif berada di zona aman, jadi belum ada item mendesak untuk dibuatkan draft pesanan pemasok.\n\n${buildSourceTag(ctx)}`;
  }

  const grouped = new Map();
  for (const item of urgentItems) {
    const supplier = item.supplier_name || 'Mitra Pemasok';
    if (!grouped.has(supplier)) {
      grouped.set(supplier, []);
    }
    grouped.get(supplier).push(item);
  }

  const sections = [];
  for (const [supplier, supplierItems] of grouped.entries()) {
    let estimatedTotal = 0;
    const lines = supplierItems.slice(0, MAX_LIST_ITEMS).map((item) => {
      const qty = computeSuggestedOrderQty(item);
      const subtotal = qty * item.unit_price;
      estimatedTotal += subtotal;
      const priceNote = item.unit_price > 0 ? ` (est. ${formatIdr(subtotal)})` : '';
      return `- ${item.name} (${item.sku}): ${qty} ${item.unit}${priceNote}`;
    });
    const totalLine =
      estimatedTotal > 0 ? `\nEstimasi total: ${formatIdr(estimatedTotal)}.` : '';
    sections.push(
      `Halo Tim ${supplier},\nKami dari Gudang Firaza ingin memesan restock untuk item berikut:\n${lines.join('\n')}${totalLine}\nMohon konfirmasi ketersediaan stok dan estimasi pengiriman. Terima kasih.`,
    );
  }

  return `${prefix}Berikut draft pesan pemesanan berdasarkan ${urgentItems.length} item prioritas (${ctx.restockItems.length > 0 ? 'Restock Priority' : 'Need Attention'}):\n\n${sections.join('\n\n---\n\n')}\n\n${buildSourceTag(ctx)}`;
}

function buildRestockReply(ctx, prefix) {
  if (ctx.restockItems.length === 0) {
    return `${prefix}Saat ini tidak ada item berstatus Restock Priority dari ${ctx.items.length} item aktif yang dipantau.\n\n${buildSourceTag(ctx)}`;
  }

  const lines = ctx.restockItems.slice(0, MAX_LIST_ITEMS).map((item, idx) => {
    const daysText = formatDaysLabel(item.current_stock, item.avg_daily_out_30d, item.days_of_supply);
    const suggestedQty = computeSuggestedOrderQty(item);
    const confText =
      item.ai?.confidence !== null && item.ai?.confidence !== undefined
        ? `, conf ${Math.round(item.ai.confidence * 100)}%`
        : '';
    return `${idx + 1}. ${item.name} (${item.sku}) — stok ${item.current_stock}/${item.min_stock} ${item.unit} (${Math.round(item.pct_of_min_stock)}% min), est. habis ${daysText}${confText}. Saran restock min. ${suggestedQty} ${item.unit}.`;
  });

  const moreNote =
    ctx.restockItems.length > MAX_LIST_ITEMS
      ? `\n...dan ${ctx.restockItems.length - MAX_LIST_ITEMS} item lainnya.`
      : '';

  return `${prefix}Terdapat ${ctx.restockItems.length} item berstatus Restock Priority yang perlu segera ditindaklanjuti:\n${lines.join('\n')}${moreNote}\n\nKetik "draft pesanan pemasok" jika ingin dibuatkan pesan order siap kirim.\n\n${buildSourceTag(ctx)}`;
}

function buildAttentionReply(ctx, prefix) {
  if (ctx.attentionItems.length === 0) {
    return `${prefix}Saat ini ada 0 item berstatus Need Attention (${ctx.restockItems.length} Restock Priority, ${ctx.safeItems.length} Safe dari ${ctx.items.length} item aktif).\n\n${buildSourceTag(ctx)}`;
  }

  const lines = ctx.attentionItems.slice(0, MAX_LIST_ITEMS).map((item, idx) => {
    const daysText = formatDaysLabel(item.current_stock, item.avg_daily_out_30d, item.days_of_supply);
    return `${idx + 1}. ${item.name} (${item.sku}) — stok ${item.current_stock}/${item.min_stock} ${item.unit} (${Math.round(item.pct_of_min_stock)}% min), est. habis ${daysText}.`;
  });

  return `${prefix}Terdapat ${ctx.attentionItems.length} item berstatus Need Attention yang perlu dipantau:\n${lines.join('\n')}\n\n${buildSourceTag(ctx)}`;
}

async function buildBottleneckReply(ctx, prefix) {
  if (ctx.packagingSummary.length === 0) {
    return `${prefix}Belum ada relasi kemasan Barang Jadi yang terdaftar di sistem.\n\n${buildSourceTag(ctx)}`;
  }

  if (ctx.bottleneckItems.length === 0) {
    return `${prefix}Kapasitas bahan kemasan saat ini mencukupi untuk seluruh Barang Jadi yang memiliki relasi kemasan (${ctx.packagingSummary.length} produk terpantau).\n\n${buildSourceTag(ctx)}`;
  }

  const detailLines = [];
  for (const row of ctx.bottleneckItems) {
    const item = ctx.items.find((entry) => entry.id === row.finished_item_id);
    const pkgDetail = item ? await loadItemPackagingDetail(item) : '';
    detailLines.push(
      `- ${row.finished_name} (${row.finished_sku}): stok jadi ${row.finished_stock} ${row.finished_unit}, kapasitas rakit maks. ${row.packaging_capacity} paket (selisih ${row.finished_stock - row.packaging_capacity} paket). ${pkgDetail}`,
    );
  }

  return `${prefix}Ditemukan ${ctx.bottleneckItems.length} produk jadi yang mengalami bottleneck kemasan:\n${detailLines.join('\n')}\n\nDisarankan prioritaskan restock bahan kemasan penghambat terlebih dahulu.\n\n${buildSourceTag(ctx)}`;
}

function buildMovementReply(ctx, prefix) {
  const stockInRow = ctx.movementAgg.find((r) => r.movement_type === 'Stock-In');
  const stockOutRow = ctx.movementAgg.find((r) => r.movement_type === 'Stock-Out');
  const totalIn = stockInRow?.total_qty ?? 0;
  const totalOut = stockOutRow?.total_qty ?? 0;

  const spikingItems = ctx.items
    .filter((item) => item.avg_daily_out_30d > 0 && item.spike_ratio >= SPIKE_RATIO_THRESHOLD)
    .sort((a, b) => b.spike_ratio - a.spike_ratio);

  const spikeText =
    spikingItems.length > 0
      ? `\n\nItem dengan lonjakan 7 hari vs rata-rata 30 hari:\n${spikingItems
          .slice(0, MAX_LIST_ITEMS)
          .map(
            (item) =>
              `- ${item.name} (${item.sku}): ${formatMetricNumber(item.avg_daily_out_7d)} ${item.unit}/hari (7h) vs ${formatMetricNumber(item.avg_daily_out_30d)} ${item.unit}/hari (30h), naik ${Math.round((item.spike_ratio - 1) * 100)}%.`,
          )
          .join('\n')}`
      : '\n\nTidak terdeteksi lonjakan permintaan 7 hari yang signifikan (di atas +20% dibanding rata-rata 30 hari).';

  const channelText =
    ctx.channelAgg.length > 0
      ? `\n\nKanal Stock-Out terbesar (30 hari): ${ctx.channelAgg.map((c) => `${c.channel} (${c.total_qty} unit)`).join(', ')}.`
      : '';

  const recentText =
    ctx.recentOut.length > 0
      ? `\n\nTransaksi Stock-Out terbaru:\n${ctx.recentOut
          .map(
            (r) =>
              `- ${r.item_name} (${r.item_sku}): -${r.quantity} ${r.item_unit} via ${r.channel}`,
          )
          .join('\n')}`
      : '';

  return `${prefix}Rekap pergerakan stok 30 hari terakhir:\n- Total Stock-In: ${totalIn.toLocaleString('id-ID')} unit (${stockInRow?.tx_count ?? 0} transaksi)\n- Total Stock-Out: ${totalOut.toLocaleString('id-ID')} unit (${stockOutRow?.tx_count ?? 0} transaksi)${channelText}${spikeText}${recentText}\n\n${buildSourceTag(ctx)}`;
}

function buildOpnameReply(ctx, prefix) {
  if (ctx.recentOpnames.length === 0) {
    return `${prefix}Belum ada catatan audit stock opname di database.\n\n${buildSourceTag(ctx)}`;
  }

  const lines = ctx.recentOpnames.map((r) => {
    const sign = r.difference > 0 ? `+${r.difference}` : `${r.difference}`;
    return `- ${r.item_name} (${r.item_sku}): sistem ${r.system_stock} vs fisik ${r.actual_stock} ${r.item_unit} (selisih ${sign}) — ${r.reason}`;
  });

  return `${prefix}Berikut ${ctx.recentOpnames.length} audit stock opname terbaru:\n${lines.join('\n')}\n\n${buildSourceTag(ctx)}`;
}

function buildOverviewReply(ctx, prefix) {
  const restockNames = ctx.restockItems
    .slice(0, MAX_LIST_ITEMS)
    .map((i) => `${i.name} (${i.current_stock}/${i.min_stock} ${i.unit})`)
    .join(', ');
  const bottleneckNames = ctx.bottleneckItems
    .map((b) => `${b.finished_name} (maks. ${b.packaging_capacity} paket)`)
    .join(', ');

  const lines = [
    `Ringkasan kondisi gudang Firaza saat ini (${ctx.items.length} item aktif):`,
    `- Restock Priority: ${ctx.restockItems.length} item${restockNames ? ` (${restockNames})` : ''}`,
    `- Need Attention: ${ctx.attentionItems.length} item`,
    `- Safe: ${ctx.safeItems.length} item`,
    `- Bottleneck Kemasan: ${ctx.bottleneckItems.length} produk${bottleneckNames ? ` (${bottleneckNames})` : ''}`,
  ];

  const tips =
    '\n\nKamu bisa menanyakan:\n- "prioritas restock"\n- "draft pesanan pemasok"\n- "cek bottleneck kemasan"\n- "rekap stock-out / lonjakan"\n- "hasil stock opname"\n- atau sebut nama/SKU item langsung (mis. "cek Paper Bag" atau "BJ-003").';

  return `${prefix}${lines.join('\n')}${tips}\n\n${buildSourceTag(ctx)}`;
}

async function buildItemDetailReply(ctx, matchedItems, prefix) {
  const details = [];
  for (const item of matchedItems.slice(0, 3)) {
    const daysText = formatDaysLabel(item.current_stock, item.avg_daily_out_30d, item.days_of_supply);
    const pkgDetail = await loadItemPackagingDetail(item);
    const reason = item.ai?.reason_text ? `\n  Alasan: ${item.ai.reason_text}` : '';
    const rec = item.ai?.recommendation_text
      ? `\n  Rekomendasi: ${item.ai.recommendation_text}`
      : '';
    const conf =
      item.ai?.confidence !== null && item.ai?.confidence !== undefined
        ? ` (confidence ${Math.round(item.ai.confidence * 100)}%)`
        : '';

    details.push(
      `- ${item.name} (${item.sku}) [${item.category}]` +
        `\n  Status: ${item.status}${conf}` +
        `\n  Stok: ${item.current_stock}/${item.min_stock} ${item.unit} (${Math.round(item.pct_of_min_stock)}% min)` +
        `\n  Laju keluar: ${formatMetricNumber(item.avg_daily_out_7d)}/hari (7h) | ${formatMetricNumber(item.avg_daily_out_30d)}/hari (30h) | est. habis ${daysText}` +
        (item.supplier_name ? `\n  Supplier: ${item.supplier_name}` : '') +
        (item.unit_price > 0 ? ` | Harga satuan: ${formatIdr(item.unit_price)}` : '') +
        `\n  Relasi kemasan: ${pkgDetail}` +
        reason +
        rec,
    );
  }

  return `${prefix}Detail stok untuk item yang kamu tanyakan:\n\n${details.join('\n\n')}\n\n${buildSourceTag(ctx)}`;
}

function buildLiveContextSnapshot(ctx) {
  const restockCount = ctx.restockItems?.length ?? 0;
  const attentionCount = ctx.attentionItems?.length ?? 0;
  const safeCount = ctx.safeItems?.length ?? 0;
  const bottlenecks = Array.isArray(ctx.bottleneckItems) ? ctx.bottleneckItems : [];

  // No. 1 & 2: Stok, prediksi, akumulasi total (SUM), dan statistik dasar per SKU
  const itemLines = ctx.items.map((item) => {
    const t = item.totals ?? {};
    const s = item.stats ?? {};
    const conf =
      item.ai?.confidence !== null && item.ai?.confidence !== undefined
        ? `, confidence=${Math.round(item.ai.confidence * 100)}%`
        : '';
    const modelTag = item.ai?.model_name ? `, model=${item.ai.model_name}` : '';
    const suggestedQty =
      item.status !== STOCK_STATUS.SAFE ? `, saran_restock=${computeSuggestedOrderQty(item)} ${item.unit}` : '';
    return (
      `- ${item.sku} | ${item.name} (${item.category}): stok=${item.current_stock}/${item.min_stock} ${item.unit} ` +
      `(${Math.round(item.pct_of_min_stock)}% min), nilai_stok=${formatIdr(item.stock_value)}, ` +
      `laju=[7h:${formatMetricNumber(item.avg_daily_out_7d)}/h, 30h:${formatMetricNumber(item.avg_daily_out_30d)}/h, spike:${item.spike_ratio.toFixed(2)}x, est_habis:${formatDaysLabel(item.current_stock, item.avg_daily_out_30d, item.days_of_supply)}], ` +
      `total_keluar=[7h:${t.out_7d}, 30h:${t.out_30d}, bulan_ini:${t.out_this_month}, total:${t.out_all}] ${item.unit}, ` +
      `total_masuk=[30h:${t.in_30d}, total:${t.in_all}] ${item.unit}, ` +
      `nilai_30h=[keluar:${formatIdr(t.out_value_30d)}, masuk:${formatIdr(t.in_value_30d)}], ` +
      `stat_order=[tx_30h:${s.out_tx_count_30d}, tx_total:${s.out_tx_count_all}, hari_aktif_30h:${s.active_out_days_30d}, avg:${s.avg_out_qty_per_tx}, median:${s.median_out_qty_per_tx}, min:${s.min_out_qty}, max:${s.max_out_qty}, stddev:${s.stddev_out_qty}, AOV:${formatIdr(s.avg_order_value)}], ` +
      `status=${item.status}${conf}${modelTag}${suggestedQty}` +
      (item.supplier_name ? `, supplier=${item.supplier_name}` : '') +
      (item.unit_price > 0 ? `, harga=${formatIdr(item.unit_price)}` : '')
    );
  });

  // No. 3: Peta resep kemasan lengkap + bottleneck
  const recipeByFinished = new Map();
  for (const row of ctx.packagingMap ?? []) {
    const key = `${row.finished_sku} (${row.finished_name}, stok ${row.finished_stock} ${row.finished_unit})`;
    const list = recipeByFinished.get(key) ?? [];
    list.push(
      `${row.qty_per_unit}x ${row.packaging_name} (${row.packaging_sku}, stok ${row.packaging_stock} ${row.packaging_unit}, ${formatIdr(row.packaging_unit_price)}/${row.packaging_unit})`,
    );
    recipeByFinished.set(key, list);
  }
  const recipeLines =
    recipeByFinished.size > 0
      ? Array.from(recipeByFinished.entries()).map(([fin, comps]) => `- ${fin} butuh: ${comps.join(' + ')}`)
      : ['- Belum ada relasi resep kemasan.'];

  const bottleneckLines =
    bottlenecks.length > 0
      ? bottlenecks.map(
          (b) =>
            `- ${b.finished_name} (${b.finished_sku}): stok barang=${b.finished_stock} ${b.finished_unit}, kapasitas kemasan=${b.packaging_capacity} paket, maks siap kirim=${b.max_packets} paket`,
        )
      : ['- Tidak ada bottleneck kemasan aktif.'];

  // Ringkasan mutasi global 30 hari
  const movIn = ctx.movementAgg.find((r) => r.movement_type === 'Stock-In');
  const movOut = ctx.movementAgg.find((r) => r.movement_type === 'Stock-Out');
  const globalMovLine =
    `Stock-In 30h: ${movIn?.total_qty ?? 0} pcs (${movIn?.tx_count ?? 0} tx, avg=${movIn?.avg_qty ?? 0} pcs/tx, total=${formatIdr(movIn?.total_value ?? 0)}) | ` +
    `Stock-Out 30h: ${movOut?.total_qty ?? 0} pcs (${movOut?.tx_count ?? 0} tx, avg=${movOut?.avg_qty ?? 0} pcs/tx, AOV=${formatIdr(movOut?.avg_value ?? 0)}, total=${formatIdr(movOut?.total_value ?? 0)})`;

  // No. 4: Kanal penjualan + tren 6 bulan + pola kalender
  const channelLines =
    ctx.channelAgg.length > 0
      ? ctx.channelAgg
          .slice(0, 5)
          .map(
            (c) =>
              `- ${c.channel}: total=${c.total_qty} pcs (${c.tx_count ?? 0} tx, avg=${c.avg_qty ?? 0} pcs/tx, max=${c.max_qty ?? 0} pcs, nilai=${formatIdr(c.total_value ?? 0)})`,
          )
      : ['- Belum ada data penjualan 30 hari terakhir.'];

  const monthlyLines =
    (ctx.monthlyTrend ?? []).length > 0
      ? ctx.monthlyTrend.map(
          (m) =>
            `- ${m.month_key}: keluar=${m.out_qty} pcs (${m.out_tx_count} tx, nilai=${formatIdr(m.out_value)}), masuk=${m.in_qty} pcs (nilai=${formatIdr(m.in_value)})`,
        )
      : ['- Belum ada riwayat bulanan.'];

  const cal = ctx.calendarPattern;
  const calendarLine = cal
    ? `Rata-rata Stock-Out harian: akhir pekan=${cal.avg_weekend_daily_out} pcs/hari vs hari kerja=${cal.avg_weekday_daily_out} pcs/hari | periode gajian (tgl 25-27)=${cal.avg_payday_daily_out} pcs/hari vs hari biasa=${cal.avg_non_payday_daily_out} pcs/hari`
    : 'Data pola kalender belum tersedia.';

  // No. 5: Valuasi aset gudang & pengelompokan supplier
  const totalAssetValue = ctx.items.reduce((sum, i) => sum + (i.stock_value || 0), 0);
  const finishedValue = ctx.items
    .filter((i) => !i.is_packaging)
    .reduce((sum, i) => sum + (i.stock_value || 0), 0);
  const packagingValue = ctx.items
    .filter((i) => i.is_packaging)
    .reduce((sum, i) => sum + (i.stock_value || 0), 0);
  const avgSkuValue = ctx.items.length > 0 ? totalAssetValue / ctx.items.length : 0;

  const supplierMap = new Map();
  for (const item of ctx.items) {
    const sup = item.supplier_name || 'Tanpa Supplier';
    const list = supplierMap.get(sup) ?? [];
    list.push(`${item.name} (${item.sku}, stok ${item.current_stock}, ${formatIdr(item.unit_price)})`);
    supplierMap.set(sup, list);
  }
  const supplierLines = Array.from(supplierMap.entries()).map(
    ([sup, list]) => `- ${sup}: ${list.join('; ')}`,
  );

  // No. 6: Statistik & riwayat Stock Opname
  const opSt = ctx.opnameStats;
  const opnameStatLine = opSt
    ? `Total audit=${opSt.audit_count}, net_selisih=${opSt.net_diff}, avg_selisih=${opSt.avg_diff}, min=${opSt.min_diff}, max=${opSt.max_diff}, total_defisit=${opSt.total_deficit_qty} pcs, total_surplus=${opSt.total_surplus_qty} pcs, estimasi_kerugian_defisit=${formatIdr(opSt.total_loss_value)}`
    : 'Belum ada statistik opname.';

  const opnameLines =
    ctx.recentOpnames.length > 0
      ? ctx.recentOpnames
          .slice(0, 5)
          .map(
            (o) =>
              `- ${o.item_name} (${o.item_sku}): sistem=${o.system_stock}, fisik=${o.actual_stock}, selisih=${o.difference > 0 ? `+${o.difference}` : o.difference} (${o.reason})`,
          )
      : ['- Belum ada catatan stock opname.'];

  // No. 7: Anomali transaksi (> AVG + 2*STDDEV) & lonjakan permintaan
  const spikingItems = ctx.items.filter((i) => i.spike_ratio >= SPIKE_RATIO_THRESHOLD);
  const spikeLine =
    spikingItems.length > 0
      ? `SKU dengan lonjakan laju 7h >= 1.2x laju 30h: ${spikingItems.map((i) => `${i.name} (${i.sku}, ${i.spike_ratio.toFixed(2)}x)`).join(', ')}`
      : 'Tidak ada SKU dengan lonjakan laju 7h >= 1.2x laju 30h saat ini.';

  const outlierLines =
    (ctx.outlierOuts ?? []).length > 0
      ? ctx.outlierOuts.map(
          (o) =>
            `- ${o.tx_date} | ${o.name} (${o.sku}): keluar ${o.quantity} ${o.unit} via ${o.channel} (avg SKU=${o.sku_avg_qty}, ambang anomali=${o.threshold_qty})`,
        )
      : ['- Tidak terdeteksi transaksi outlier (> avg + 2*stddev) dalam 60 hari terakhir.'];

  return [
    `RINGKASAN LIVE GUDANG FIRAZA (PostgreSQL Neon + Prediksi ML Terbaru):`,
    `Total SKU aktif: ${ctx.items.length} | Restock Priority: ${restockCount} | Need Attention: ${attentionCount} | Safe: ${safeCount} | Bottleneck Kemasan: ${bottlenecks.length}`,
    `Valuasi aset stok: Total=${formatIdr(totalAssetValue)} (Barang Jadi=${formatIdr(finishedValue)}, Bahan Kemasan=${formatIdr(packagingValue)}, Rata-rata/SKU=${formatIdr(avgSkuValue)})`,
    `Mutasi global 30h: ${globalMovLine}`,
    '',
    'DAFTAR STOK, AKUMULASI TOTAL (SUM), STATISTIK DASAR, & PREDIKSI PER SKU:',
    ...itemLines,
    '',
    'PETA RESEP KEMASAN (product_packaging_map):',
    ...recipeLines,
    '',
    'BOTTLENECK KEMASAN (v_packaging_bottleneck):',
    ...bottleneckLines,
    '',
    'STATISTIK KANAL PENJUALAN 30 HARI TERAKHIR:',
    ...channelLines,
    '',
    'TREN MUTASI 6 BULAN TERAKHIR:',
    ...monthlyLines,
    `Pola kalender: ${calendarLine}`,
    '',
    'PENGELOMPOKAN SKU PER SUPPLIER:',
    ...supplierLines,
    '',
    'STATISTIK & AUDIT STOCK OPNAME:',
    `Statistik opname: ${opnameStatLine}`,
    ...opnameLines,
    '',
    'ANOMALI & LONJAKAN PERMINTAAN:',
    spikeLine,
    ...outlierLines,
  ].join('\n');
}

function buildGeminiSystemInstruction(ctx) {
  return [
    'Kamu adalah Agent Rara, asisten operasional & analitik gudang resmi untuk UMKM Firaza (retail hampers dan personalized gifts).',
    'Aturan wajib:',
    '1. Jawab HANYA berdasarkan DATA LIVE GUDANG FIRAZA di bawah ini (yang mencakup stok live, akumulasi total SUM masuk/keluar, statistik dasar COUNT/AVG/MEDIAN/MIN/MAX/STDDEV, resep kemasan, tren 6 bulan, pola kalender, valuasi aset, supplier, statistik opname, anomali, dan prediksi XGBoost H=3). Jangan pernah mengarang SKU, angka, harga, atau supplier di luar data.',
    '2. Gunakan bahasa Indonesia yang ramah, ringkas, terstruktur (gunakan poin/daftar rapi), dan langsung memberikan interpretasi serta rekomendasi operasional konkret.',
    '3. Jika pengguna meminta simulasi produksi gabungan beberapa produk, hitung kebutuhan kemasan gabungan berdasarkan PETA RESEP KEMASAN di bawah ini.',
    '4. Jika pertanyaan pengguna berada DI LUAR konteks inventori, gudang, stok, kemasan, supplier, transaksi, atau operasional UMKM Firaza (misalnya politik, resep masakan, pemrograman, gosip, atau tugas umum), TOLAK dengan sopan dalam 1-2 kalimat lalu arahkan kembali ke topik stok gudang Firaza.',
    '5. Jangan menuliskan kalimat catatan/disclaimer tentang AI bisa keliru atau pendukung keputusan (decision support), karena UI sudah menampilkannya di bawah kolom input.',
    '',
    buildLiveContextSnapshot(ctx),
  ].join('\n');
}

async function callSingleGeminiModel({ model, apiKey, systemText, contents, timeoutMs }) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: systemText }],
      },
      contents,
      generationConfig: {
        temperature: 0.2,
        maxOutputTokens: 1000,
      },
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  const rawText = await response.text();
  let parsed = null;
  try {
    parsed = rawText ? JSON.parse(rawText) : null;
  } catch {
    parsed = null;
  }

  if (!response.ok) {
    const errMsg = parsed?.error?.message || rawText || response.statusText;
    const err = new Error(`Gemini (${model}) HTTP ${response.status}: ${errMsg}`);
    err.httpStatus = response.status;
    throw err;
  }

  const parts = parsed?.candidates?.[0]?.content?.parts;
  const replyText = Array.isArray(parts)
    ? parts
        .map((p) => (typeof p?.text === 'string' ? p.text : ''))
        .join('')
        .trim()
    : '';

  if (!replyText) {
    throw new Error(`Gemini (${model}) mengembalikan respons kosong.`);
  }

  return { replyText, usedModel: model };
}

async function callGeminiApi({ message, history = [], attachments = [], ctx }) {
  const apiKey = env.gemini.apiKey;
  const primaryModel = env.gemini.model;
  const fallbackModels = ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-3.1-flash-lite'];
  const candidateModels = Array.from(new Set([primaryModel, ...fallbackModels].filter(Boolean)));

  const contents = [];
  const cleanHistory = Array.isArray(history) ? history.slice(-MAX_GEMINI_HISTORY_TURNS) : [];
  for (const turn of cleanHistory) {
    const text = String(turn?.text ?? '').trim();
    if (!text) continue;
    const role = turn?.role === 'assistant' || turn?.role === 'model' ? 'model' : 'user';
    contents.push({ role, parts: [{ text }] });
  }

  const attachmentNote =
    Array.isArray(attachments) && attachments.length > 0
      ? `[Pengguna melampirkan ${attachments.length} file: ${attachments.map((a) => a?.name || 'file').join(', ')}. Isi file belum diparsing, jawab berdasarkan data live gudang.]\n`
      : '';

  const userPrompt = `${attachmentNote}${message || 'Tolong berikan ringkasan kondisi stok gudang Firaza saat ini.'}`;
  contents.push({ role: 'user', parts: [{ text: userPrompt }] });

  const systemText = buildGeminiSystemInstruction(ctx);
  let lastError = null;

  for (let i = 0; i < candidateModels.length; i += 1) {
    const model = candidateModels[i];
    const timeoutMs = i === 0 ? 4500 : 4000;
    try {
      return await callSingleGeminiModel({
        model,
        apiKey,
        systemText,
        contents,
        timeoutMs,
      });
    } catch (error) {
      lastError = error;
      const retryable = error?.httpStatus === 404 || error?.httpStatus === 429 || error?.httpStatus === 503 || error?.name === 'TimeoutError';
      if (!retryable || i === candidateModels.length - 1) {
        throw error;
      }
      console.warn(`[gemini-chat] ${error.message} -> mencoba model cadangan berikutnya...`);
    }
  }

  throw lastError || new Error('Semua kandidat model Gemini gagal merespons.');
}

async function buildRuleSqlReply(ctx, normalized, attachments, attachmentPrefix) {
  if (!normalized && attachments.length > 0) {
    return buildOverviewReply(ctx, attachmentPrefix);
  }

  const matchedItems = findMentionedItems(normalized, ctx.items);
  if (
    matchedItems.length > 0 &&
    !matchesAny(normalized, ['draft', 'pesanan', 'pemasok', 'po ', 'semua', 'daftar'])
  ) {
    return buildItemDetailReply(ctx, matchedItems, attachmentPrefix);
  }

  if (matchesAny(normalized, ['draft', 'pemasok', 'pesanan', 'supplier', 'pesan ulang', 'order'])) {
    return buildSupplierDraftReply(ctx, attachmentPrefix);
  }

  if (matchesAny(normalized, ['restock', 'prioritas', 'habis', 'kritis', 'urgent'])) {
    return buildRestockReply(ctx, attachmentPrefix);
  }

  if (matchesAny(normalized, ['attention', 'perhatian', 'menipis', 'waspada'])) {
    return buildAttentionReply(ctx, attachmentPrefix);
  }

  if (matchesAny(normalized, ['kemasan', 'bottleneck', 'paket', 'rakit'])) {
    return buildBottleneckReply(ctx, attachmentPrefix);
  }

  if (
    matchesAny(normalized, [
      'anomali',
      'lonjakan',
      'stock-out',
      'stock out',
      'keluar',
      'stock-in',
      'stock in',
      'masuk',
      'ramai',
      'rekap',
      'mutasi',
      'kanal',
      'shopee',
      'tiktok',
      'whatsapp',
      'website',
      'penjualan',
    ])
  ) {
    return buildMovementReply(ctx, attachmentPrefix);
  }

  if (matchesAny(normalized, ['opname', 'selisih', 'audit', 'fisik', 'rusak'])) {
    return buildOpnameReply(ctx, attachmentPrefix);
  }

  return buildOverviewReply(ctx, attachmentPrefix);
}

export async function generateChatReply({ message = '', attachments = [], history = [] } = {}) {
  const cleanMessage = String(message ?? '').trim();
  const normalized = normalizeText(cleanMessage);
  const ctx = await loadLiveWarehouseContext();

  const attachmentPrefix =
    Array.isArray(attachments) && attachments.length > 0
      ? `Catatan: ${attachments.length} lampiran (${attachments.map((a) => `"${a?.name || 'file'}"`).join(', ')}) telah diterima. Analisis isi lampiran belum diaktifkan, jadi jawaban berikut menggunakan data live gudang di database.\n\n`
      : '';

  if (isGeminiConfigured()) {
    try {
      const { replyText, usedModel } = await callGeminiApi({
        message: cleanMessage,
        history,
        attachments,
        ctx,
      });
      return {
        reply: replyText,
        source: 'gemini_api',
        model: usedModel,
      };
    } catch (error) {
      console.warn(`[gemini-chat] Gagal menghubungi Gemini API, fallback ke SQL rule: ${error.message}`);
      const fallbackReply = await buildRuleSqlReply(ctx, normalized, attachments, attachmentPrefix);
      return {
        reply: fallbackReply,
        source: 'fallback_after_api_error',
      };
    }
  }

  const ruleReply = await buildRuleSqlReply(ctx, normalized, attachments, attachmentPrefix);
  return {
    reply: ruleReply,
    source: 'fallback_rule_sql',
  };
}
