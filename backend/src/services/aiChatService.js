import { query } from '../config/db.js';
import {
  STOCK_STATUS,
  computeFallbackStatus,
  formatMetricNumber,
} from '../utils/status.js';

const DEFAULT_MIN_ORDER_QTY = 10;
const MAX_LIST_ITEMS = 6;
const SPIKE_RATIO_THRESHOLD = 1.2;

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
  const [featuresRes, bottleneckRes, latestAiRes, movementAggRes, channelAggRes, recentOutRes, opnameRes] =
    await Promise.all([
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
          COALESCE(SUM(quantity), 0)::INTEGER AS total_qty
        FROM stock_movements
        WHERE (created_at AT TIME ZONE 'Asia/Jakarta')::DATE >=
              ((NOW() AT TIME ZONE 'Asia/Jakarta')::DATE - 29)
        GROUP BY movement_type
      `),
      query(`
        SELECT
          channel,
          COALESCE(SUM(quantity), 0)::INTEGER AS total_qty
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
    ]);

  const aiByItemId = new Map(latestAiRes.rows.map((row) => [row.item_id, row]));

  const items = featuresRes.rows.map((row) => {
    const ai = aiByItemId.get(row.item_id) ?? null;
    const status = ai?.predicted_status || computeFallbackStatus(row.current_stock, row.min_stock);
    const avg7 = Number(row.avg_daily_out_7d) || 0;
    const avg30 = Number(row.avg_daily_out_30d) || 0;
    const spikeRatio = avg30 > 0 ? avg7 / avg30 : 0;

    return {
      id: row.item_id,
      sku: row.sku,
      name: row.name,
      category: row.category,
      unit: row.unit,
      current_stock: Number(row.current_stock) || 0,
      min_stock: Number(row.min_stock) || 0,
      pct_of_min_stock: Number(row.pct_of_min_stock) || 0,
      avg_daily_out_7d: avg7,
      avg_daily_out_30d: avg30,
      days_of_supply: Number(row.days_of_supply) || 0,
      is_packaging: Number(row.is_packaging) === 1,
      supplier_name: row.supplier_name || '',
      unit_price: Number(row.unit_price) || 0,
      status,
      spike_ratio: spikeRatio,
      ai,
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
    movementAgg: movementAggRes.rows,
    channelAgg: channelAggRes.rows,
    recentOut: recentOutRes.rows,
    recentOpnames: opnameRes.rows,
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

export async function generateChatReply({ message = '', attachments = [] } = {}) {
  const cleanMessage = String(message ?? '').trim();
  const normalized = normalizeText(cleanMessage);
  const ctx = await loadLiveWarehouseContext();

  const attachmentPrefix =
    Array.isArray(attachments) && attachments.length > 0
      ? `Catatan: ${attachments.length} lampiran (${attachments.map((a) => `"${a?.name || 'file'}"`).join(', ')}) telah diterima. Analisis isi lampiran belum diaktifkan, jadi jawaban berikut menggunakan data live gudang di database.\n\n`
      : '';

  if (!normalized && attachments.length > 0) {
    return {
      reply: buildOverviewReply(ctx, attachmentPrefix),
      source: 'fallback_rule_sql',
    };
  }

  const matchedItems = findMentionedItems(normalized, ctx.items);
  if (
    matchedItems.length > 0 &&
    !matchesAny(normalized, ['draft', 'pesanan', 'pemasok', 'po ', 'semua', 'daftar'])
  ) {
    return {
      reply: await buildItemDetailReply(ctx, matchedItems, attachmentPrefix),
      source: 'fallback_rule_sql',
    };
  }

  if (matchesAny(normalized, ['draft', 'pemasok', 'pesanan', 'supplier', 'pesan ulang', 'order'])) {
    return {
      reply: buildSupplierDraftReply(ctx, attachmentPrefix),
      source: 'fallback_rule_sql',
    };
  }

  if (matchesAny(normalized, ['restock', 'prioritas', 'habis', 'kritis', 'urgent'])) {
    return {
      reply: buildRestockReply(ctx, attachmentPrefix),
      source: 'fallback_rule_sql',
    };
  }

  if (matchesAny(normalized, ['attention', 'perhatian', 'menipis', 'waspada'])) {
    return {
      reply: buildAttentionReply(ctx, attachmentPrefix),
      source: 'fallback_rule_sql',
    };
  }

  if (matchesAny(normalized, ['kemasan', 'bottleneck', 'paket', 'rakit'])) {
    return {
      reply: await buildBottleneckReply(ctx, attachmentPrefix),
      source: 'fallback_rule_sql',
    };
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
    return {
      reply: buildMovementReply(ctx, attachmentPrefix),
      source: 'fallback_rule_sql',
    };
  }

  if (matchesAny(normalized, ['opname', 'selisih', 'audit', 'fisik', 'rusak'])) {
    return {
      reply: buildOpnameReply(ctx, attachmentPrefix),
      source: 'fallback_rule_sql',
    };
  }

  return {
    reply: buildOverviewReply(ctx, attachmentPrefix),
    source: 'fallback_rule_sql',
  };
}
