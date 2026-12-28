import { query, withTransaction } from '../config/db.js';
import { safeRefreshAiPredictions } from '../services/aiPredictionService.js';
import { ApiError } from '../utils/errors.js';
import { isNonNegativePgInt, parsePositiveId } from '../utils/status.js';

function mapOpnameRow(row) {
  return {
    id: row.id,
    item_id: row.item_id,
    system_stock: row.system_stock,
    actual_stock: row.actual_stock,
    difference: row.difference,
    reason: row.reason,
    audited_at: row.audited_at,
    item_name: row.item_name ?? 'Item Terhapus',
    item_sku: row.item_sku ?? '-',
    item_category: row.item_category ?? '-',
    item_unit: row.item_unit ?? 'pcs',
    item_unit_price: row.item_unit_price ?? 0,
    is_delete_locked: Boolean(row.is_delete_locked),
  };
}

async function fetchEnrichedOpnameById(opnameId) {
  const { rows } = await query(
    `
    SELECT
      o.*,
      i.name AS item_name,
      i.sku AS item_sku,
      i.category AS item_category,
      i.unit AS item_unit,
      i.unit_price AS item_unit_price,
      CASE
        WHEN o.difference > 0 AND (
          i.current_stock < o.difference
          OR EXISTS (
            SELECT 1
            FROM stock_movements m
            WHERE m.item_id = o.item_id
              AND m.movement_type = 'Stock-Out'
              AND m.created_at >= o.audited_at
          )
        ) THEN TRUE
        ELSE FALSE
      END AS is_delete_locked
    FROM stock_opname o
    LEFT JOIN items i ON i.id = o.item_id
    WHERE o.id = $1
    `,
    [opnameId],
  );
  if (rows.length === 0) {
    throw new ApiError('Data stock opname tidak ditemukan.', 404);
  }
  return mapOpnameRow(rows[0]);
}

export async function getOpnames(_req, res) {
  const { rows } = await query(`
    SELECT
      o.*,
      i.name AS item_name,
      i.sku AS item_sku,
      i.category AS item_category,
      i.unit AS item_unit,
      i.unit_price AS item_unit_price,
      CASE
        WHEN o.difference > 0 AND (
          i.current_stock < o.difference
          OR EXISTS (
            SELECT 1
            FROM stock_movements m
            WHERE m.item_id = o.item_id
              AND m.movement_type = 'Stock-Out'
              AND m.created_at >= o.audited_at
          )
        ) THEN TRUE
        ELSE FALSE
      END AS is_delete_locked
    FROM stock_opname o
    LEFT JOIN items i ON i.id = o.item_id
    ORDER BY o.audited_at DESC, o.id DESC
  `);

  res.json(rows.map(mapOpnameRow));
}

export async function createOpname(req, res) {
  const payload = req.body ?? {};
  const itemId = parsePositiveId(payload.item_id);
  if (!itemId) {
    throw new ApiError('Item tidak valid.', 400);
  }

  if (
    payload.actual_stock === '' ||
    payload.actual_stock === null ||
    payload.actual_stock === undefined
  ) {
    throw new ApiError('Stok aktual wajib diisi.', 400);
  }

  const actualStock = Number(payload.actual_stock);
  // schema.sql enforces chk_so_reason_nonempty (btrim(reason) <> ''), so default empty notes to '-'
  const reason = String(payload.reason ?? '').trim() || '-';

  if (!isNonNegativePgInt(actualStock)) {
    throw new ApiError('Stok fisik tidak boleh bernilai negatif.', 400);
  }

  const createdId = await withTransaction(async (client) => {
    const itemRes = await client.query(
      'SELECT * FROM items WHERE id = $1 AND is_active = TRUE FOR UPDATE',
      [itemId],
    );
    if (itemRes.rows.length === 0) {
      throw new ApiError('Item tidak ditemukan atau tidak aktif.', 404);
    }

    const item = itemRes.rows[0];
    const systemStock = item.current_stock;
    const difference = actualStock - systemStock;

    await client.query('UPDATE items SET current_stock = $1 WHERE id = $2', [actualStock, item.id]);
    const inserted = await client.query(
      `
      INSERT INTO stock_opname (item_id, system_stock, actual_stock, difference, reason, audited_at)
      VALUES ($1, $2, $3, $4, $5, NOW())
      RETURNING id
      `,
      [item.id, systemStock, actualStock, difference, reason],
    );
    return inserted.rows[0].id;
  });

  await safeRefreshAiPredictions({ itemIds: [itemId], context: 'createOpname' });
  const created = await fetchEnrichedOpnameById(createdId);
  res.status(201).json(created);
}

export async function updateOpname(req, res) {
  const opnameId = parsePositiveId(req.params.id);
  if (!opnameId) {
    throw new ApiError('ID stock opname tidak valid.', 400);
  }

  const payload = req.body ?? {};
  if (
    payload.actual_stock === '' ||
    payload.actual_stock === null ||
    payload.actual_stock === undefined
  ) {
    throw new ApiError('Stok aktual wajib diisi.', 400);
  }

  const actualStock = Number(payload.actual_stock);
  // schema.sql enforces chk_so_reason_nonempty (btrim(reason) <> ''), so default empty notes to '-'
  const reason = String(payload.reason ?? '').trim() || '-';

  if (!isNonNegativePgInt(actualStock)) {
    throw new ApiError('Stok fisik tidak boleh bernilai negatif.', 400);
  }

  const affectedItemId = await withTransaction(async (client) => {
    const existingRes = await client.query('SELECT * FROM stock_opname WHERE id = $1 FOR UPDATE', [
      opnameId,
    ]);
    if (existingRes.rows.length === 0) {
      throw new ApiError('Data stock opname tidak ditemukan.', 404);
    }

    const existing = existingRes.rows[0];
    if (payload.item_id !== undefined && Number(payload.item_id) !== existing.item_id) {
      throw new ApiError('Nama item tidak dapat diubah saat mengedit stock opname.', 400);
    }

    const itemRes = await client.query(
      'SELECT * FROM items WHERE id = $1 AND is_active = TRUE FOR UPDATE',
      [existing.item_id],
    );
    if (itemRes.rows.length === 0) {
      throw new ApiError('Item tidak ditemukan atau tidak aktif.', 404);
    }
    const item = itemRes.rows[0];

    const nextDifference = actualStock - existing.system_stock;
    const stockDelta = nextDifference - existing.difference;
    const nextCurrentStock = item.current_stock + stockDelta;

    if (nextCurrentStock < 0) {
      const minAllowedActual = existing.actual_stock - item.current_stock;
      throw new ApiError(
        `Stok aktual minimal ${minAllowedActual} ${item.unit} karena sebagian stok sudah keluar.`,
        400,
      );
    }

    await client.query('UPDATE items SET current_stock = $1 WHERE id = $2', [
      nextCurrentStock,
      item.id,
    ]);
    await client.query(
      `
      UPDATE stock_opname
      SET actual_stock = $1, difference = $2, reason = $3
      WHERE id = $4
      `,
      [actualStock, nextDifference, reason, opnameId],
    );
    return item.id;
  });

  await safeRefreshAiPredictions({ itemIds: [affectedItemId], context: 'updateOpname' });
  const updated = await fetchEnrichedOpnameById(opnameId);
  res.json(updated);
}

export async function deleteOpname(req, res) {
  const opnameId = parsePositiveId(req.params.id);
  if (!opnameId) {
    throw new ApiError('ID stock opname tidak valid.', 400);
  }

  const affectedItemId = await withTransaction(async (client) => {
    const existingRes = await client.query('SELECT * FROM stock_opname WHERE id = $1 FOR UPDATE', [
      opnameId,
    ]);
    if (existingRes.rows.length === 0) {
      throw new ApiError('Data stock opname tidak ditemukan.', 404);
    }

    const target = existingRes.rows[0];
    const itemRes = await client.query('SELECT * FROM items WHERE id = $1 FOR UPDATE', [
      target.item_id,
    ]);
    const item = itemRes.rows[0] ?? null;

    if (target.difference > 0) {
      const subsequentOutRes = await client.query(
        `
        SELECT 1
        FROM stock_movements
        WHERE item_id = $1 AND movement_type = 'Stock-Out' AND created_at >= $2
        LIMIT 1
        `,
        [target.item_id, target.audited_at],
      );
      if (subsequentOutRes.rows.length > 0 || (item && item.current_stock < target.difference)) {
        throw new ApiError(
          'Data stock opname ini tidak dapat dihapus karena stok hasil penyesuaian sudah terpakai.',
          400,
        );
      }
    }

    if (item) {
      const revertedStock = item.current_stock - target.difference;
      if (revertedStock < 0) {
        throw new ApiError(
          'Penghapusan dibatalkan karena akan menyebabkan stok item menjadi negatif.',
          400,
        );
      }
      await client.query('UPDATE items SET current_stock = $1 WHERE id = $2', [
        revertedStock,
        item.id,
      ]);
    }

    await client.query('DELETE FROM stock_opname WHERE id = $1', [opnameId]);
    return target.item_id;
  });

  await safeRefreshAiPredictions({ itemIds: [affectedItemId], context: 'deleteOpname' });
  res.json({ id: opnameId, deleted: true });
}
