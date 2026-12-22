import { query, withTransaction } from '../config/db.js';
import { safeRefreshAiPredictions } from '../services/aiPredictionService.js';
import { ApiError } from '../utils/errors.js';
import {
  AUTO_PACKAGING_PREFIX,
  DEFAULT_STOCK_IN_CHANNELS,
  DEFAULT_STOCK_OUT_CHANNELS,
  ITEM_CATEGORIES,
  MOVEMENT_TYPES,
  extractParentItemNameFromNote,
  isAutoPackagingNote,
  isNonNegativePgInt,
  parsePositiveId,
} from '../utils/status.js';

function buildAutoChildLookup(allRows) {
  const map = new Map();
  for (const candidate of allRows) {
    if (
      isAutoPackagingNote(candidate.notes) &&
      candidate.movement_type === MOVEMENT_TYPES.STOCK_OUT
    ) {
      const parentName = extractParentItemNameFromNote(candidate.notes);
      const key = `${candidate.channel}\0${parentName ?? ''}\0${new Date(candidate.created_at).getTime()}`;
      let list = map.get(key);
      if (!list) {
        list = [];
        map.set(key, list);
      }
      list.push({
        packaging_item_id: candidate.item_id,
        quantity: candidate.quantity,
      });
    }
  }
  return map;
}

function mapMovementRow(row, autoChildLookup) {
  const isAutoPackaging = isAutoPackagingNote(row.notes);
  const parentItemName = extractParentItemNameFromNote(row.notes);
  const key = `${row.channel}\0${row.item_name ?? ''}\0${new Date(row.created_at).getTime()}`;
  const packagingDeductions = !isAutoPackaging ? (autoChildLookup.get(key) ?? []) : [];

  return {
    id: row.id,
    item_id: row.item_id,
    movement_type: row.movement_type,
    quantity: row.quantity,
    channel: row.channel,
    counterparty: row.counterparty ?? '',
    unit_price: row.unit_price ?? 0,
    total_price: row.total_price ?? 0,
    notes: row.notes ?? '',
    resulting_stock: row.resulting_stock,
    created_at: row.created_at,
    item_name: row.item_name ?? 'Item Terhapus',
    item_sku: row.item_sku ?? '-',
    item_category: row.item_category ?? '-',
    item_unit: row.item_unit ?? 'pcs',
    parent_movement_id: null,
    is_auto_packaging: isAutoPackaging,
    parent_item_name: parentItemName,
    packaging_deductions: packagingDeductions,
    is_delete_locked: Boolean(row.is_delete_locked),
  };
}

async function fetchEnrichedMovements({ movementId = null, client = null } = {}) {
  const exec = client ? client.query.bind(client) : query;
  const { rows } = await exec(`
    WITH latest_out AS (
      SELECT item_id, MAX(created_at) AS max_out_at
      FROM stock_movements
      WHERE movement_type = 'Stock-Out'
      GROUP BY item_id
    )
    SELECT
      m.*,
      i.name AS item_name,
      i.sku AS item_sku,
      i.category AS item_category,
      i.unit AS item_unit,
      i.current_stock AS item_current_stock,
      CASE
        WHEN m.movement_type = 'Stock-In' AND (
          i.current_stock < m.quantity
          OR (lo.max_out_at IS NOT NULL AND lo.max_out_at >= m.created_at)
        ) THEN TRUE
        ELSE FALSE
      END AS is_delete_locked
    FROM stock_movements m
    LEFT JOIN items i ON i.id = m.item_id
    LEFT JOIN latest_out lo ON lo.item_id = m.item_id
    ORDER BY
      m.created_at DESC,
      CASE WHEN m.notes LIKE 'Kemasan otomatis:%' THEN 1 ELSE 0 END ASC,
      m.id ASC
  `);

  const autoChildLookup = buildAutoChildLookup(rows);

  if (movementId !== null) {
    const target = rows.find((r) => r.id === movementId);
    if (!target) {
      throw new ApiError('Data transaksi tidak ditemukan.', 404);
    }
    return mapMovementRow(target, autoChildLookup);
  }

  return rows.map((row) => mapMovementRow(row, autoChildLookup));
}

async function loadPackagingPlan(client, finishedItem, quantity, stockOverridesById = new Map()) {
  if (finishedItem.category !== ITEM_CATEGORIES.FINISHED_GOODS) {
    throw new ApiError('Transaksi Stock-Out hanya dapat dilakukan pada item Barang Jadi.', 400);
  }

  const { rows: mappings } = await client.query(
    `
    SELECT
      m.packaging_item_id,
      m.qty_per_unit,
      p.id,
      p.name,
      p.current_stock,
      p.is_active
    FROM product_packaging_map m
    JOIN items p ON p.id = m.packaging_item_id
    WHERE m.finished_item_id = $1
    ORDER BY m.packaging_item_id ASC
    FOR UPDATE OF p
    `,
    [finishedItem.id],
  );

  if (mappings.length === 0) {
    throw new ApiError(
      `Item "${finishedItem.name}" belum memiliki pengaturan relasi kemasan.`,
      400,
    );
  }

  const plan = [];
  for (const mapping of mappings) {
    if (!mapping.is_active) {
      throw new ApiError('Salah satu komponen kemasan tidak aktif atau tidak ditemukan.', 400);
    }

    const requiredQty = quantity * mapping.qty_per_unit;
    const availableStock = stockOverridesById.has(mapping.packaging_item_id)
      ? stockOverridesById.get(mapping.packaging_item_id)
      : mapping.current_stock;

    if (requiredQty > availableStock) {
      throw new ApiError('Melebihi stok tersedia untuk transaksi ini.', 400);
    }

    plan.push({
      packaging_item_id: mapping.packaging_item_id,
      packaging_name: mapping.name,
      requiredQty,
      nextPkgStock: availableStock - requiredQty,
    });
  }

  return plan;
}

export async function getMovements(_req, res) {
  const movements = await fetchEnrichedMovements();
  res.json(movements);
}

export async function getChannelSuggestions(req, res) {
  const movementType = String(req.query.type ?? '').trim();
  if (movementType !== MOVEMENT_TYPES.STOCK_IN && movementType !== MOVEMENT_TYPES.STOCK_OUT) {
    throw new ApiError('Parameter type harus Stock-In atau Stock-Out.', 400);
  }

  const defaults =
    movementType === MOVEMENT_TYPES.STOCK_IN
      ? DEFAULT_STOCK_IN_CHANNELS
      : DEFAULT_STOCK_OUT_CHANNELS;

  const [movementChannelsRes, supplierRes] = await Promise.all([
    query(
      `
      SELECT DISTINCT btrim(channel) AS channel
      FROM stock_movements
      WHERE movement_type = $1 AND btrim(channel) <> ''
      `,
      [movementType],
    ),
    movementType === MOVEMENT_TYPES.STOCK_IN
      ? query(
          `
          SELECT DISTINCT btrim(supplier_name) AS supplier_name
          FROM items
          WHERE is_active = TRUE AND btrim(supplier_name) <> ''
          `,
        )
      : Promise.resolve({ rows: [] }),
  ]);

  const uniqueList = Array.from(
    new Set([
      ...defaults,
      ...supplierRes.rows.map((r) => r.supplier_name),
      ...movementChannelsRes.rows.map((r) => r.channel),
    ]),
  ).sort((a, b) => a.localeCompare(b, 'id-ID'));

  res.json(uniqueList);
}

export async function createMovement(req, res) {
  const payload = req.body ?? {};
  const itemId = parsePositiveId(payload.item_id);
  const movementType = payload.movement_type;
  const quantity = Number(payload.quantity);
  const channel = String(payload.channel ?? '').trim();
  const counterparty = String(payload.counterparty ?? '').trim();
  const notes = String(payload.notes ?? '').trim();

  if (!itemId) {
    throw new ApiError('Item tidak valid.', 400);
  }
  if (movementType !== MOVEMENT_TYPES.STOCK_IN && movementType !== MOVEMENT_TYPES.STOCK_OUT) {
    throw new ApiError('Jenis mutasi tidak valid.', 400);
  }
  if (!Number.isInteger(quantity) || quantity <= 0) {
    throw new ApiError('Jumlah harus berupa angka bulat positif (> 0).', 400);
  }
  if (!channel) {
    throw new ApiError(
      movementType === MOVEMENT_TYPES.STOCK_IN
        ? 'Supplier wajib diisi.'
        : 'Sumber Order / kanal wajib diisi.',
      400,
    );
  }

  const totalPriceRaw = Number(payload.total_price ?? 0);
  if (!isNonNegativePgInt(Math.round(totalPriceRaw)) || Number.isNaN(totalPriceRaw) || totalPriceRaw < 0) {
    throw new ApiError('Total harga tidak boleh bernilai negatif.', 400);
  }
  const totalPrice = Math.round(totalPriceRaw);

  const { createdId, affectedItemIds } = await withTransaction(async (client) => {
    const itemRes = await client.query(
      'SELECT * FROM items WHERE id = $1 AND is_active = TRUE FOR UPDATE',
      [itemId],
    );
    if (itemRes.rows.length === 0) {
      throw new ApiError('Item tidak ditemukan atau tidak aktif.', 404);
    }

    const item = itemRes.rows[0];
    const unitPriceRaw = Number(payload.unit_price ?? item.unit_price ?? 0);
    const unitPrice =
      Number.isFinite(unitPriceRaw) && unitPriceRaw >= 0 && isNonNegativePgInt(Math.round(unitPriceRaw))
        ? Math.round(unitPriceRaw)
        : 0;

    if (movementType === MOVEMENT_TYPES.STOCK_OUT) {
      if (quantity > item.current_stock) {
        throw new ApiError('Stok tidak mencukupi untuk transaksi ini', 400);
      }

      const packagingPlan = await loadPackagingPlan(client, item, quantity);
      const nextFinishedStock = item.current_stock - quantity;

      await client.query('UPDATE items SET current_stock = $1 WHERE id = $2', [
        nextFinishedStock,
        item.id,
      ]);

      const parentRes = await client.query(
        `
        INSERT INTO stock_movements (
          item_id, movement_type, quantity, channel, counterparty, unit_price, total_price, notes, resulting_stock, created_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
        RETURNING id
        `,
        [
          item.id,
          movementType,
          quantity,
          channel,
          counterparty,
          unitPrice,
          totalPrice,
          notes,
          nextFinishedStock,
        ],
      );

      for (const pkg of packagingPlan) {
        await client.query('UPDATE items SET current_stock = $1 WHERE id = $2', [
          pkg.nextPkgStock,
          pkg.packaging_item_id,
        ]);
        await client.query(
          `
          INSERT INTO stock_movements (
            item_id, movement_type, quantity, channel, counterparty, unit_price, total_price, notes, resulting_stock, created_at
          )
          VALUES ($1, 'Stock-Out', $2, $3, $4, 0, 0, $5, $6, NOW())
          `,
          [
            pkg.packaging_item_id,
            pkg.requiredQty,
            channel,
            counterparty,
            `${AUTO_PACKAGING_PREFIX}${item.name}`,
            pkg.nextPkgStock,
          ],
        );
      }

      return {
        createdId: parentRes.rows[0].id,
        affectedItemIds: [item.id, ...packagingPlan.map((pkg) => pkg.packaging_item_id)],
      };
    }

    const nextStock = item.current_stock + quantity;
    await client.query('UPDATE items SET current_stock = $1 WHERE id = $2', [nextStock, item.id]);

    const inserted = await client.query(
      `
      INSERT INTO stock_movements (
        item_id, movement_type, quantity, channel, counterparty, unit_price, total_price, notes, resulting_stock, created_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
      RETURNING id
      `,
      [item.id, movementType, quantity, channel, counterparty, unitPrice, totalPrice, notes, nextStock],
    );

    return {
      createdId: inserted.rows[0].id,
      affectedItemIds: [item.id],
    };
  });

  await safeRefreshAiPredictions({ itemIds: affectedItemIds, context: 'createMovement' });
  const created = await fetchEnrichedMovements({ movementId: createdId });
  res.status(201).json(created);
}

async function findMatchingAutoChildren(client, parentRow, parentItemName) {
  if (parentRow.movement_type !== MOVEMENT_TYPES.STOCK_OUT) {
    return [];
  }
  // pg parses TIMESTAMPTZ to JS Date (millisecond precision), dropping PostgreSQL microseconds
  const { rows } = await client.query(
    `
    SELECT *
    FROM stock_movements
    WHERE movement_type = 'Stock-Out'
      AND channel = $1
      AND notes = $2
      AND created_at BETWEEN ($3::timestamptz - INTERVAL '5 milliseconds') AND ($3::timestamptz + INTERVAL '5 milliseconds')
      AND id <> $4
    ORDER BY id ASC
    FOR UPDATE
    `,
    [parentRow.channel, `${AUTO_PACKAGING_PREFIX}${parentItemName}`, parentRow.created_at, parentRow.id],
  );
  return rows;
}

export async function updateMovement(req, res) {
  const movementId = parsePositiveId(req.params.id);
  if (!movementId) {
    throw new ApiError('ID transaksi tidak valid.', 400);
  }

  const payload = req.body ?? {};
  const nextQuantity = Number(payload.quantity);
  const nextChannel = String(payload.channel ?? '').trim();
  const nextCounterparty =
    payload.counterparty !== undefined ? String(payload.counterparty ?? '').trim() : undefined;
  const nextNotes = String(payload.notes ?? '').trim();

  if (!Number.isInteger(nextQuantity) || nextQuantity <= 0) {
    throw new ApiError('Jumlah harus berupa angka bulat positif (> 0).', 400);
  }

  const totalPriceRaw = Number(payload.total_price ?? 0);
  if (Number.isNaN(totalPriceRaw) || totalPriceRaw < 0 || !isNonNegativePgInt(Math.round(totalPriceRaw))) {
    throw new ApiError('Total harga tidak boleh bernilai negatif.', 400);
  }
  const nextTotalPrice = Math.round(totalPriceRaw);

  const affectedItemIds = await withTransaction(async (client) => {
    const existingRes = await client.query(
      'SELECT * FROM stock_movements WHERE id = $1 FOR UPDATE',
      [movementId],
    );
    if (existingRes.rows.length === 0) {
      throw new ApiError('Data transaksi tidak ditemukan.', 404);
    }

    const existing = existingRes.rows[0];
    if (isAutoPackagingNote(existing.notes)) {
      throw new ApiError(
        'Transaksi kemasan otomatis mengikuti transaksi Barang Jadi induknya.',
        400,
      );
    }
    if (payload.item_id !== undefined && Number(payload.item_id) !== existing.item_id) {
      throw new ApiError('Nama item tidak dapat diubah saat mengedit transaksi.', 400);
    }
    if (payload.movement_type !== undefined && payload.movement_type !== existing.movement_type) {
      throw new ApiError('Jenis mutasi tidak dapat diubah saat mengedit transaksi.', 400);
    }
    if (!nextChannel) {
      throw new ApiError(
        existing.movement_type === MOVEMENT_TYPES.STOCK_IN
          ? 'Supplier wajib diisi.'
          : 'Sumber Order / kanal wajib diisi.',
        400,
      );
    }

    const itemRes = await client.query(
      'SELECT * FROM items WHERE id = $1 AND is_active = TRUE FOR UPDATE',
      [existing.item_id],
    );
    if (itemRes.rows.length === 0) {
      throw new ApiError('Item tidak ditemukan atau tidak aktif.', 404);
    }
    const item = itemRes.rows[0];

    const children = await findMatchingAutoChildren(client, existing, item.name);
    const revertedStocksById = new Map();
    revertedStocksById.set(
      item.id,
      existing.movement_type === MOVEMENT_TYPES.STOCK_IN
        ? item.current_stock - existing.quantity
        : item.current_stock + existing.quantity,
    );

    if (children.length > 0) {
      const childIds = Array.from(new Set(children.map((c) => c.item_id)));
      const childItemsRes = await client.query(
        'SELECT id, current_stock FROM items WHERE id = ANY($1::INT[]) FOR UPDATE',
        [childIds],
      );
      for (const childItem of childItemsRes.rows) {
        revertedStocksById.set(childItem.id, childItem.current_stock);
      }
      for (const child of children) {
        revertedStocksById.set(
          child.item_id,
          (revertedStocksById.get(child.item_id) ?? 0) + child.quantity,
        );
      }
    }

    const baseNextItemStock = revertedStocksById.get(item.id);
    let finalNextItemStock = baseNextItemStock;
    let packagingPlan = [];

    if (existing.movement_type === MOVEMENT_TYPES.STOCK_OUT) {
      if (nextQuantity > Math.max(0, baseNextItemStock) || baseNextItemStock - nextQuantity < 0) {
        throw new ApiError('Stok tidak mencukupi untuk transaksi ini', 400);
      }
      packagingPlan = await loadPackagingPlan(client, item, nextQuantity, revertedStocksById);
      finalNextItemStock = baseNextItemStock - nextQuantity;
    } else {
      finalNextItemStock = baseNextItemStock + nextQuantity;
      if (finalNextItemStock < 0) {
        throw new ApiError('Stok tidak mencukupi untuk perubahan transaksi ini', 400);
      }
    }

    const unitPriceRaw = Number(payload.unit_price ?? existing.unit_price ?? item.unit_price ?? 0);
    const nextUnitPrice =
      Number.isFinite(unitPriceRaw) && unitPriceRaw >= 0 && isNonNegativePgInt(Math.round(unitPriceRaw))
        ? Math.round(unitPriceRaw)
        : 0;

    // Apply reverted stocks first
    for (const [targetItemId, revertedVal] of revertedStocksById.entries()) {
      await client.query('UPDATE items SET current_stock = $1 WHERE id = $2', [
        revertedVal,
        targetItemId,
      ]);
    }
    await client.query('UPDATE items SET current_stock = $1 WHERE id = $2', [
      finalNextItemStock,
      item.id,
    ]);

    if (children.length > 0) {
      await client.query('DELETE FROM stock_movements WHERE id = ANY($1::INT[])', [
        children.map((c) => c.id),
      ]);
    }

    const counterpartyValue =
      nextCounterparty !== undefined ? nextCounterparty : existing.counterparty;

    await client.query(
      `
      UPDATE stock_movements
      SET
        quantity = $1,
        channel = $2,
        counterparty = $3,
        unit_price = $4,
        total_price = $5,
        notes = $6,
        resulting_stock = $7,
        created_at = NOW()
      WHERE id = $8
      `,
      [
        nextQuantity,
        nextChannel,
        counterpartyValue,
        nextUnitPrice,
        nextTotalPrice,
        nextNotes,
        finalNextItemStock,
        movementId,
      ],
    );

    if (existing.movement_type === MOVEMENT_TYPES.STOCK_OUT) {
      for (const pkg of packagingPlan) {
        await client.query('UPDATE items SET current_stock = $1 WHERE id = $2', [
          pkg.nextPkgStock,
          pkg.packaging_item_id,
        ]);
        await client.query(
          `
          INSERT INTO stock_movements (
            item_id, movement_type, quantity, channel, counterparty, unit_price, total_price, notes, resulting_stock, created_at
          )
          VALUES ($1, 'Stock-Out', $2, $3, $4, 0, 0, $5, $6, NOW())
          `,
          [
            pkg.packaging_item_id,
            pkg.requiredQty,
            nextChannel,
            counterpartyValue,
            `${AUTO_PACKAGING_PREFIX}${item.name}`,
            pkg.nextPkgStock,
          ],
        );
      }
    }

    return [
      item.id,
      ...children.map((c) => c.item_id),
      ...packagingPlan.map((pkg) => pkg.packaging_item_id),
    ];
  });

  await safeRefreshAiPredictions({ itemIds: affectedItemIds, context: 'updateMovement' });
  const updated = await fetchEnrichedMovements({ movementId });
  res.json(updated);
}

export async function deleteMovement(req, res) {
  const movementId = parsePositiveId(req.params.id);
  if (!movementId) {
    throw new ApiError('ID transaksi tidak valid.', 400);
  }

  const affectedItemIds = await withTransaction(async (client) => {
    const existingRes = await client.query(
      'SELECT * FROM stock_movements WHERE id = $1 FOR UPDATE',
      [movementId],
    );
    if (existingRes.rows.length === 0) {
      throw new ApiError('Data transaksi tidak ditemukan.', 404);
    }

    const target = existingRes.rows[0];
    if (isAutoPackagingNote(target.notes)) {
      throw new ApiError(
        'Transaksi kemasan otomatis mengikuti transaksi Barang Jadi induknya.',
        400,
      );
    }

    const itemRes = await client.query('SELECT * FROM items WHERE id = $1 FOR UPDATE', [
      target.item_id,
    ]);
    const item = itemRes.rows[0] ?? null;

    if (target.movement_type === MOVEMENT_TYPES.STOCK_IN) {
      const subsequentOutRes = await client.query(
        `
        SELECT 1
        FROM stock_movements
        WHERE item_id = $1 AND movement_type = 'Stock-Out' AND created_at >= $2
        LIMIT 1
        `,
        [target.item_id, target.created_at],
      );
      if (subsequentOutRes.rows.length > 0 || (item && item.current_stock < target.quantity)) {
        throw new ApiError(
          'Transaksi Stock-In ini tidak dapat dihapus karena item sudah memiliki transaksi Stock-Out setelahnya.',
          400,
        );
      }
    }

    const children = item ? await findMatchingAutoChildren(client, target, item.name) : [];

    if (item) {
      const adjusted =
        target.movement_type === MOVEMENT_TYPES.STOCK_IN
          ? item.current_stock - target.quantity
          : item.current_stock + target.quantity;
      await client.query('UPDATE items SET current_stock = $1 WHERE id = $2', [
        Math.max(0, adjusted),
        item.id,
      ]);
    }

    for (const child of children) {
      await client.query('UPDATE items SET current_stock = current_stock + $1 WHERE id = $2', [
        child.quantity,
        child.item_id,
      ]);
    }

    if (children.length > 0) {
      await client.query('DELETE FROM stock_movements WHERE id = ANY($1::INT[])', [
        children.map((c) => c.id),
      ]);
    }
    await client.query('DELETE FROM stock_movements WHERE id = $1', [movementId]);

    return [target.item_id, ...children.map((c) => c.item_id)];
  });

  await safeRefreshAiPredictions({ itemIds: affectedItemIds, context: 'deleteMovement' });
  res.json({ id: movementId, deleted: true });
}
