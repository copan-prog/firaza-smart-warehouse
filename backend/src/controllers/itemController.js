import { query, withTransaction } from '../config/db.js';
import { safeRefreshAiPredictions } from '../services/aiPredictionService.js';
import { ApiError } from '../utils/errors.js';
import {
  ITEM_CATEGORIES,
  STOCK_STATUS,
  computeFallbackStatus,
  formatMetricNumber,
  isNonNegativePgInt,
  parsePositiveId,
} from '../utils/status.js';

function mapItemRow(row, packagingMapRows, latestAiByItemId) {
  const packagingRequirements =
    row.category === ITEM_CATEGORIES.FINISHED_GOODS
      ? packagingMapRows
          .filter((entry) => entry.finished_item_id === row.id)
          .map((entry) => ({
            packaging_item_id: entry.packaging_item_id,
            packaging_name: entry.packaging_name,
            packaging_unit: entry.packaging_unit ?? 'pcs',
            packaging_unit_price: entry.packaging_unit_price ?? 0,
            packaging_current_stock: entry.packaging_current_stock ?? 0,
            qty_per_unit: entry.qty_per_unit,
          }))
      : [];

  const packagingCostPerUnit = packagingRequirements.reduce(
    (sum, req) => sum + (Number(req.packaging_unit_price) || 0) * req.qty_per_unit,
    0,
  );
  const unitPrice = Number(row.unit_price) || 0;
  const packagedUnitPrice = unitPrice + packagingCostPerUnit;

  const packagingCount = packagingRequirements.length;
  const usedInPackagingCount = packagingMapRows.filter(
    (entry) => entry.packaging_item_id === row.id,
  ).length;
  const aiRow = latestAiByItemId?.get(row.id);

  return {
    id: row.id,
    sku: row.sku,
    name: row.name,
    category: row.category,
    unit: row.unit,
    initial_stock: row.initial_stock,
    current_stock: row.current_stock,
    min_stock: row.min_stock,
    supplier: row.supplier_name ?? '',
    supplier_name: row.supplier_name ?? '',
    unit_price: unitPrice,
    is_active: row.is_active,
    created_at: row.created_at,
    updated_at: row.updated_at,
    deleted_at: row.deleted_at,
    ai_status: aiRow?.predicted_status || computeFallbackStatus(row.current_stock, row.min_stock),
    packaging_count: packagingCount,
    packaging_requirements: packagingRequirements,
    packaged_unit_price: packagedUnitPrice,
    used_in_packaging_count: usedInPackagingCount,
    has_packaging_relation: packagingCount > 0 || usedInPackagingCount > 0,
  };
}

async function fetchPackagingMapRows(client = null) {
  const exec = client ? client.query.bind(client) : query;
  const { rows } = await exec(`
    SELECT
      m.id,
      m.finished_item_id,
      m.packaging_item_id,
      m.qty_per_unit,
      p.name AS packaging_name,
      p.sku AS packaging_sku,
      p.unit AS packaging_unit,
      p.unit_price AS packaging_unit_price,
      p.current_stock AS packaging_current_stock
    FROM product_packaging_map m
    JOIN items p ON p.id = m.packaging_item_id AND p.is_active = TRUE
    JOIN items f ON f.id = m.finished_item_id AND f.is_active = TRUE
    ORDER BY m.id ASC
  `);
  return rows;
}

async function fetchLatestAiByItemId() {
  const { rows } = await query(`
    SELECT DISTINCT ON (item_id)
      item_id,
      predicted_status
    FROM ai_predictions_log
    ORDER BY item_id, created_at DESC, id DESC
  `);
  return new Map(rows.map((r) => [r.item_id, r]));
}

async function fetchEnrichedItemById(itemId) {
  const [itemRes, packagingRows, latestAiByItemId] = await Promise.all([
    query('SELECT * FROM items WHERE id = $1 AND is_active = TRUE', [itemId]),
    fetchPackagingMapRows(),
    fetchLatestAiByItemId(),
  ]);

  if (itemRes.rows.length === 0) {
    throw new ApiError('Item tidak ditemukan.', 404);
  }

  return mapItemRow(itemRes.rows[0], packagingRows, latestAiByItemId);
}

function validateItemPayload(payload, { isUpdate = false } = {}) {
  const sku = String(payload.sku ?? '').trim().toUpperCase();
  const name = String(payload.name ?? '').trim();
  const category = payload.category;
  const unit = String(payload.unit ?? '').trim();

  if (!sku) throw new ApiError('SKU wajib diisi.', 400);
  if (!name) throw new ApiError('Nama item wajib diisi.', 400);
  if (
    category !== ITEM_CATEGORIES.FINISHED_GOODS &&
    category !== ITEM_CATEGORIES.PACKAGING_MATERIAL
  ) {
    throw new ApiError('Kategori item tidak valid.', 400);
  }
  if (!unit) throw new ApiError('Satuan unit wajib diisi.', 400);

  if (payload.min_stock === '' || payload.min_stock === null || payload.min_stock === undefined) {
    throw new ApiError('Batas stok minimum tidak valid', 400);
  }
  const minStock = Number(payload.min_stock);
  if (!isNonNegativePgInt(minStock)) {
    throw new ApiError('Batas stok minimum tidak valid', 400);
  }

  const rawStock = payload.current_stock ?? payload.initial_stock ?? 0;
  const currentStock = Number(rawStock);
  if (!isUpdate && !isNonNegativePgInt(currentStock)) {
    throw new ApiError('Stok tidak boleh bernilai negatif.', 400);
  }

  const supplier = String(payload.supplier ?? payload.supplier_name ?? '').trim();
  const unitPrice = Number(payload.unit_price ?? 0);
  if (!isNonNegativePgInt(unitPrice)) {
    throw new ApiError('Harga satuan tidak valid.', 400);
  }

  return {
    sku,
    name,
    category,
    unit,
    minStock,
    currentStock,
    supplier,
    unitPrice,
  };
}

export async function getItems(_req, res) {
  const [itemsRes, packagingRows, latestAiByItemId] = await Promise.all([
    query('SELECT * FROM items WHERE is_active = TRUE ORDER BY id DESC'),
    fetchPackagingMapRows(),
    fetchLatestAiByItemId(),
  ]);

  res.json(itemsRes.rows.map((row) => mapItemRow(row, packagingRows, latestAiByItemId)));
}

export async function createItem(req, res) {
  const validated = validateItemPayload(req.body ?? {}, { isUpdate: false });

  try {
    const { rows } = await query(
      `
      INSERT INTO items (
        sku, name, category, unit, initial_stock, current_stock, min_stock, supplier_name, unit_price
      )
      VALUES ($1, $2, $3, $4, $5, $5, $6, $7, $8)
      RETURNING id
      `,
      [
        validated.sku,
        validated.name,
        validated.category,
        validated.unit,
        validated.currentStock,
        validated.minStock,
        validated.supplier,
        validated.unitPrice,
      ],
    );

    await safeRefreshAiPredictions({ itemIds: [rows[0].id], context: 'createItem' });
    const created = await fetchEnrichedItemById(rows[0].id);
    res.status(201).json(created);
  } catch (error) {
    if (error?.code === '23505') {
      throw new ApiError(`SKU "${validated.sku}" sudah digunakan oleh item aktif.`, 409);
    }
    throw error;
  }
}

export async function updateItem(req, res) {
  const itemId = parsePositiveId(req.params.id);
  if (!itemId) {
    throw new ApiError('ID item tidak valid.', 400);
  }

  const payload = req.body ?? {};

  await withTransaction(async (client) => {
    const existingRes = await client.query(
      'SELECT * FROM items WHERE id = $1 AND is_active = TRUE FOR UPDATE',
      [itemId],
    );
    if (existingRes.rows.length === 0) {
      throw new ApiError('Item tidak ditemukan.', 404);
    }

    const existing = existingRes.rows[0];
    if (payload.category && payload.category !== existing.category) {
      const relRes = await client.query(
        'SELECT 1 FROM product_packaging_map WHERE finished_item_id = $1 OR packaging_item_id = $1 LIMIT 1',
        [itemId],
      );
      if (relRes.rows.length > 0) {
        throw new ApiError(
          'Kategori tidak dapat diubah karena item masih terhubung pada relasi kemasan.',
          400,
        );
      }
    }

    const validated = validateItemPayload(
      {
        sku: payload.sku ?? existing.sku,
        name: payload.name ?? existing.name,
        category: payload.category ?? existing.category,
        unit: payload.unit ?? existing.unit,
        min_stock: payload.min_stock ?? existing.min_stock,
        supplier: payload.supplier ?? payload.supplier_name ?? existing.supplier_name,
        unit_price: payload.unit_price ?? existing.unit_price,
      },
      { isUpdate: true },
    );

    try {
      await client.query(
        `
        UPDATE items
        SET
          sku = $1,
          name = $2,
          category = $3,
          unit = $4,
          min_stock = $5,
          supplier_name = $6,
          unit_price = $7
        WHERE id = $8
        `,
        [
          validated.sku,
          validated.name,
          validated.category,
          validated.unit,
          validated.minStock,
          validated.supplier,
          validated.unitPrice,
          itemId,
        ],
      );
    } catch (error) {
      if (error?.code === '23505') {
        throw new ApiError(`SKU "${validated.sku}" sudah digunakan oleh item aktif.`, 409);
      }
      throw error;
    }
  });

  await safeRefreshAiPredictions({ itemIds: [itemId], context: 'updateItem' });
  const updated = await fetchEnrichedItemById(itemId);
  res.json(updated);
}

export async function deleteItem(req, res) {
  const itemId = parsePositiveId(req.params.id);
  if (!itemId) {
    throw new ApiError('ID item tidak valid.', 400);
  }

  await withTransaction(async (client) => {
    const existingRes = await client.query(
      'SELECT id FROM items WHERE id = $1 AND is_active = TRUE FOR UPDATE',
      [itemId],
    );
    if (existingRes.rows.length === 0) {
      throw new ApiError('Item tidak ditemukan.', 404);
    }

    await client.query(
      'DELETE FROM product_packaging_map WHERE finished_item_id = $1 OR packaging_item_id = $1',
      [itemId],
    );
    await client.query(
      'UPDATE items SET is_active = FALSE, deleted_at = NOW() WHERE id = $1',
      [itemId],
    );
  });

  res.json({ id: itemId, deleted: true });
}

async function listPackagingMappingsForItem(finishedItemId) {
  const { rows } = await query(
    `
    SELECT
      m.id,
      m.finished_item_id,
      m.packaging_item_id,
      m.qty_per_unit,
      p.name AS packaging_name,
      p.sku AS packaging_sku,
      p.current_stock AS packaging_stock,
      p.unit AS packaging_unit,
      p.unit_price AS packaging_unit_price
    FROM product_packaging_map m
    JOIN items p ON p.id = m.packaging_item_id
    WHERE m.finished_item_id = $1
    ORDER BY m.id ASC
    `,
    [finishedItemId],
  );
  return rows;
}

export async function getPackagingMappings(req, res) {
  const finishedItemId = parsePositiveId(req.params.id);
  if (!finishedItemId) {
    throw new ApiError('ID item tidak valid.', 400);
  }
  const rows = await listPackagingMappingsForItem(finishedItemId);
  res.json(rows);
}

export async function savePackagingMappings(req, res) {
  const finishedItemId = parsePositiveId(req.params.id);
  if (!finishedItemId) {
    throw new ApiError('ID item tidak valid.', 400);
  }

  const rawMappings = Array.isArray(req.body?.mappings) ? req.body.mappings : [];
  const seenPackagingIds = new Set();
  const validRows = [];

  for (const row of rawMappings) {
    const pkgId = Number(row?.packaging_item_id);
    const qty = Number(row?.qty_per_unit);
    if (!Number.isInteger(pkgId) || pkgId <= 0 || !Number.isInteger(qty) || qty <= 0) {
      continue;
    }
    if (seenPackagingIds.has(pkgId)) {
      continue;
    }
    seenPackagingIds.add(pkgId);
    validRows.push({ packaging_item_id: pkgId, qty_per_unit: qty });
  }

  await withTransaction(async (client) => {
    const finishedRes = await client.query(
      'SELECT id, category FROM items WHERE id = $1 AND is_active = TRUE FOR UPDATE',
      [finishedItemId],
    );
    if (finishedRes.rows.length === 0) {
      throw new ApiError('Item tidak ditemukan.', 404);
    }
    if (finishedRes.rows[0].category !== ITEM_CATEGORIES.FINISHED_GOODS) {
      throw new ApiError('Relasi kemasan hanya dapat diatur untuk item Barang Jadi.', 400);
    }

    await client.query('DELETE FROM product_packaging_map WHERE finished_item_id = $1', [
      finishedItemId,
    ]);

    for (const row of validRows) {
      await client.query(
        `
        INSERT INTO product_packaging_map (finished_item_id, packaging_item_id, qty_per_unit)
        VALUES ($1, $2, $3)
        `,
        [finishedItemId, row.packaging_item_id, row.qty_per_unit],
      );
    }
  });

  const updated = await listPackagingMappingsForItem(finishedItemId);
  res.json(updated);
}

async function buildPackagingRelationText(item, status) {
  if (item.category === ITEM_CATEGORIES.PACKAGING_MATERIAL) {
    const { rows } = await query(
      `
      SELECT f.name
      FROM product_packaging_map m
      JOIN items f ON f.id = m.finished_item_id AND f.is_active = TRUE
      WHERE m.packaging_item_id = $1
      ORDER BY f.name ASC
      `,
      [item.id],
    );

    if (rows.length === 0) {
      return `${item.name} belum terhubung dengan paket Barang Jadi mana pun.`;
    }
    const finishedNames = rows.map((r) => r.name).join(', ');
    if (status === STOCK_STATUS.SAFE) {
      return `${item.name} digunakan oleh ${finishedNames}. Ketersediaan ${item.current_stock} ${item.unit} saat ini mencukupi untuk mendukung persiapan paket.`;
    }
    return `${item.name} digunakan oleh ${finishedNames}. Ketersediaan ${item.current_stock} ${item.unit} dapat membatasi jumlah paket yang dapat disiapkan.`;
  }

  const { rows } = await query(
    `
    SELECT p.name, p.current_stock, m.qty_per_unit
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

  const packageNames = rows.map((r) => r.name).join(', ');
  const bottleneck = rows.reduce((minEntry, entry) => {
    const possiblePacks = Math.floor(entry.current_stock / entry.qty_per_unit);
    if (!minEntry || possiblePacks < minEntry.possiblePacks) {
      return { name: entry.name, possiblePacks };
    }
    return minEntry;
  }, null);

  return `${item.name} memerlukan komponen ${packageNames}. Kapasitas rakit maksimal saat ini ${bottleneck.possiblePacks} paket (dibatasi oleh ${bottleneck.name}).`;
}

export async function getItemPriorityReason(req, res) {
  const itemId = parsePositiveId(req.params.id);
  if (!itemId) {
    throw new ApiError('ID item tidak valid.', 400);
  }

  const [featureRes, itemMetaRes, aiRes] = await Promise.all([
    query('SELECT * FROM v_item_features_live WHERE item_id = $1', [itemId]),
    query('SELECT updated_at FROM items WHERE id = $1 AND is_active = TRUE', [itemId]),
    query(
      `
      SELECT *
      FROM ai_predictions_log
      WHERE item_id = $1
      ORDER BY created_at DESC, id DESC
      LIMIT 1
      `,
      [itemId],
    ),
  ]);

  if (featureRes.rows.length === 0) {
    throw new ApiError('Item tidak ditemukan.', 404);
  }

  const feature = featureRes.rows[0];
  const itemUpdatedAt = itemMetaRes.rows[0]?.updated_at ?? null;
  const rawAiRow = aiRes.rows[0] ?? null;
  const isAiStale =
    Boolean(rawAiRow && itemUpdatedAt) &&
    new Date(rawAiRow.created_at).getTime() < new Date(itemUpdatedAt).getTime();
  // Ignore stale AI prediction when item was updated after last prediction (e.g., AI refresh timed out)
  const aiRow = isAiStale ? null : rawAiRow;
  const item = {
    id: feature.item_id,
    sku: feature.sku,
    name: feature.name,
    category: feature.category,
    unit: feature.unit,
    current_stock: feature.current_stock,
    min_stock: feature.min_stock,
  };

  const status =
    aiRow?.predicted_status || computeFallbackStatus(item.current_stock, item.min_stock);
  const pctOfMinStock = Math.round(Number(feature.pct_of_min_stock) || 0);
  const avgDailyOut30d = Number(feature.avg_daily_out_30d) || 0;
  const daysOfSupply =
    item.current_stock === 0
      ? 0
      : avgDailyOut30d > 0
        ? Math.max(1, Math.round(Number(feature.days_of_supply) || 0))
        : null;

  const dailyOutLabel =
    avgDailyOut30d > 0
      ? `${formatMetricNumber(avgDailyOut30d)} ${item.unit} / hari`
      : `0 ${item.unit} / hari`;
  const daysOfSupplyLabel = daysOfSupply !== null ? `${daysOfSupply} hari` : 'Belum ada data';

  let reasonText = aiRow?.reason_text ?? '';
  let recommendationText = aiRow?.recommendation_text ?? '';

  if (!reasonText || !recommendationText) {
    const rateSuffix =
      avgDailyOut30d > 0 && daysOfSupply !== null
        ? ` Dengan laju keluar ${formatMetricNumber(avgDailyOut30d)} ${item.unit} per hari, persediaan diperkirakan bertahan sekitar ${daysOfSupply} hari.`
        : ' Belum terdapat transaksi keluar dalam 30 hari terakhir.';

    if (status === STOCK_STATUS.RESTOCK_PRIORITY) {
      if (item.current_stock === 0) {
        reasonText = `Stok ${item.name} saat ini habis (0 ${item.unit}) dan berada di bawah batas minimum ${item.min_stock} ${item.unit}.${rateSuffix}`;
      } else {
        const relationWord = item.current_stock < item.min_stock ? 'di bawah' : 'tepat pada';
        reasonText = `Stok ${item.current_stock} ${item.unit} berada ${relationWord} batas minimum ${item.min_stock} ${item.unit}.${rateSuffix}`;
      }

      const shortage = item.min_stock - item.current_stock;
      recommendationText =
        shortage > 0
          ? `Prioritaskan pengadaan lebih dari ${shortage} ${item.unit} agar stok kembali aman di atas batas minimum.`
          : `Segera jadwalkan pengadaan tambahan agar stok tidak turun di bawah batas minimum ${item.min_stock} ${item.unit}.`;
    } else if (status === STOCK_STATUS.NEED_ATTENTION) {
      reasonText = `Stok ${item.current_stock} ${item.unit} mulai mendekati batas minimum ${item.min_stock} ${item.unit} (${pctOfMinStock}% dari batas minimum).${rateSuffix}`;
      recommendationText = `Siapkan rencana restock dalam waktu dekat sebelum persediaan menyentuh batas minimum ${item.min_stock} ${item.unit}.`;
    } else {
      reasonText = `Stok ${item.current_stock} ${item.unit} berada di atas batas minimum ${item.min_stock} ${item.unit} (${pctOfMinStock}% dari batas minimum).${rateSuffix}`;
      recommendationText =
        'Pertahankan pemantauan stok secara berkala. Belum diperlukan pengadaan segera.';
    }
  }

  const packagingRelationText = await buildPackagingRelationText(item, status);

  res.json({
    itemId: item.id,
    sku: item.sku,
    name: item.name,
    unit: item.unit,
    currentStock: item.current_stock,
    minStock: item.min_stock,
    status,
    pctOfMinStock,
    dailyOutLabel,
    daysOfSupplyLabel,
    reasonText,
    packagingRelationText,
    recommendationText,
    modelName: aiRow?.model_name ?? null,
    confidence: aiRow?.confidence ?? null,
    predictedAt: aiRow?.created_at ?? null,
  });
}
