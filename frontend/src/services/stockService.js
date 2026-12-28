import { ApiError, apiRequest } from './apiClient';
import { getJakartaMonthYear } from '../utils/formatters';
import {
  DEFAULT_STOCK_IN_CHANNELS,
  DEFAULT_STOCK_OUT_CHANNELS,
  ITEM_CATEGORIES,
  MOVEMENT_TYPES,
  mockStore,
  saveHiddenChannels,
} from './mockStore';

export { MOVEMENT_TYPES };

const USE_MOCK = import.meta.env.VITE_USE_MOCK !== 'false';
const MOCK_DELAY_MS = 180;
const ALL_MONTHS_FILTER = 'ALL';

function delay(ms = MOCK_DELAY_MS) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function findActiveItem(itemId) {
  const item = mockStore.items.find((entry) => entry.id === Number(itemId) && entry.is_active);
  if (!item) {
    throw new ApiError('Item tidak ditemukan atau tidak aktif.', 404);
  }
  return item;
}

function getFinishedItemPackagingPlan(finishedItem, quantity, availableStocksById) {
  if (finishedItem.category !== ITEM_CATEGORIES.FINISHED_GOODS) {
    throw new ApiError('Transaksi Stock-Out hanya dapat dilakukan pada item Barang Jadi.', 400);
  }

  const mappings = mockStore.packagingMap.filter(
    (entry) => entry.finished_item_id === finishedItem.id,
  );
  if (mappings.length === 0) {
    throw new ApiError(
      `Item "${finishedItem.name}" belum memiliki pengaturan relasi kemasan.`,
      400,
    );
  }

  const plan = [];
  for (const mapping of mappings) {
    const pkgItem = mockStore.items.find(
      (entry) => entry.id === mapping.packaging_item_id && entry.is_active,
    );
    if (!pkgItem) {
      throw new ApiError('Salah satu komponen kemasan tidak aktif atau tidak ditemukan.', 400);
    }

    const requiredQty = quantity * mapping.qty_per_unit;
    const availableStock = availableStocksById.get(pkgItem.id) ?? pkgItem.current_stock;

    if (requiredQty > availableStock) {
      throw new ApiError('Melebihi stok tersedia untuk transaksi ini.', 400);
    }

    plan.push({
      pkgItem,
      requiredQty,
      nextPkgStock: availableStock - requiredQty,
    });
  }

  return plan;
}

function isStockInDeleteLocked(movement, item) {
  if (movement.movement_type !== MOVEMENT_TYPES.STOCK_IN) {
    return false;
  }

  const movementOriginTime = new Date(
    movement.original_created_at ?? movement.created_at,
  ).getTime();

  const hasSubsequentStockOut = mockStore.movements.some((entry) => {
    if (entry.movement_type !== MOVEMENT_TYPES.STOCK_OUT || entry.item_id !== movement.item_id) {
      return false;
    }
    const outEffectiveTime = new Date(entry.created_at).getTime();
    return outEffectiveTime >= movementOriginTime;
  });

  if (hasSubsequentStockOut) {
    return true;
  }

  return Boolean(item && item.current_stock < movement.quantity);
}

function enrichMovement(movement) {
  const item = mockStore.items.find((entry) => entry.id === movement.item_id);
  const parentMovement = movement.parent_movement_id
    ? mockStore.movements.find((entry) => entry.id === movement.parent_movement_id)
    : null;
  const parentItem = parentMovement
    ? mockStore.items.find((entry) => entry.id === parentMovement.item_id)
    : null;

  const packagingDeductions = !movement.is_auto_packaging
    ? mockStore.movements
        .filter((entry) => entry.parent_movement_id === movement.id)
        .map((entry) => ({
          packaging_item_id: entry.item_id,
          quantity: entry.quantity,
        }))
    : [];

  return {
    ...movement,
    item_name: item?.name ?? 'Item Terhapus',
    item_sku: item?.sku ?? '-',
    item_category: item?.category ?? '-',
    item_unit: item?.unit ?? 'pcs',
    parent_item_name: parentItem?.name ?? null,
    packaging_deductions: packagingDeductions,
    is_delete_locked: isStockInDeleteLocked(movement, item),
  };
}

function isOpnameDeleteLocked(opname, item) {
  if (opname.difference <= 0) {
    return false;
  }

  const opnameOriginTime = new Date(
    opname.original_audited_at ?? opname.audited_at,
  ).getTime();

  const hasSubsequentStockOut = mockStore.movements.some((entry) => {
    if (entry.movement_type !== MOVEMENT_TYPES.STOCK_OUT || entry.item_id !== opname.item_id) {
      return false;
    }
    const outEffectiveTime = new Date(entry.created_at).getTime();
    return outEffectiveTime >= opnameOriginTime;
  });

  if (hasSubsequentStockOut) {
    return true;
  }

  return Boolean(item && item.current_stock < opname.difference);
}

function enrichOpname(opname) {
  const item = mockStore.items.find((entry) => entry.id === opname.item_id);
  return {
    ...opname,
    item_name: item?.name ?? 'Item Terhapus',
    item_sku: item?.sku ?? '-',
    item_category: item?.category ?? '-',
    item_unit: item?.unit ?? 'pcs',
    item_unit_price: item?.unit_price ?? 0,
    is_delete_locked: isOpnameDeleteLocked(opname, item),
  };
}

export async function getMovements() {
  if (!USE_MOCK) {
    return apiRequest('/movements');
  }
  await delay();
  return [...mockStore.movements]
    .sort((a, b) => {
      const timeDiff = new Date(b.created_at) - new Date(a.created_at);
      if (timeDiff !== 0) return timeDiff;
      if (Boolean(a.is_auto_packaging) !== Boolean(b.is_auto_packaging)) {
        return a.is_auto_packaging ? 1 : -1;
      }
      return a.id - b.id;
    })
    .map(enrichMovement);
}

export async function getMovementsForExport({ month, year }) {
  if (!USE_MOCK) {
    const params = new URLSearchParams({ year: String(year) });
    if (month !== ALL_MONTHS_FILTER) {
      params.set('month', String(month));
    }
    return apiRequest(`/movements?${params.toString()}`);
  }

  const allMovements = await getMovements();
  return allMovements.filter((entry) => {
    const { month: entryMonth, year: entryYear } = getJakartaMonthYear(entry.created_at);
    const matchesYear = String(entryYear) === String(year);
    const matchesMonth =
      month === ALL_MONTHS_FILTER || String(entryMonth) === String(month);
    return matchesYear && matchesMonth;
  });
}

export async function getChannelSuggestions(movementType) {
  if (!USE_MOCK) {
    return apiRequest(`/movements/channels?type=${encodeURIComponent(movementType)}`);
  }
  await delay(60);
  const defaults =
    movementType === MOVEMENT_TYPES.STOCK_IN
      ? DEFAULT_STOCK_IN_CHANNELS
      : DEFAULT_STOCK_OUT_CHANNELS;
  const fromMovements = mockStore.movements
    .filter((entry) => entry.movement_type === movementType && entry.channel?.trim())
    .map((entry) => entry.channel.trim());
  const fromItemSuppliers =
    movementType === MOVEMENT_TYPES.STOCK_IN
      ? mockStore.items
          .filter((item) => item.is_active && item.supplier?.trim())
          .map((item) => item.supplier.trim())
      : [];

  const hiddenSet = new Set(mockStore.hiddenChannels[movementType] ?? []);
  const uniqueList = Array.from(new Set([...defaults, ...fromItemSuppliers, ...fromMovements]))
    .filter((channelName) => !hiddenSet.has(channelName))
    .sort((a, b) => a.localeCompare(b, 'id-ID'));

  return uniqueList;
}

export function hideChannelSuggestion(movementType, channelName) {
  const currentHidden = mockStore.hiddenChannels[movementType] ?? [];
  if (!currentHidden.includes(channelName)) {
    mockStore.hiddenChannels[movementType] = [...currentHidden, channelName];
    saveHiddenChannels(mockStore.hiddenChannels);
  }
}

export function unhideChannelSuggestion(movementType, channelName) {
  const currentHidden = mockStore.hiddenChannels[movementType] ?? [];
  if (currentHidden.includes(channelName)) {
    mockStore.hiddenChannels[movementType] = currentHidden.filter((name) => name !== channelName);
    saveHiddenChannels(mockStore.hiddenChannels);
  }
}

export async function createMovement(payload) {
  if (!USE_MOCK) {
    return apiRequest('/movements', { method: 'POST', body: JSON.stringify(payload) });
  }
  await delay();

  const item = findActiveItem(payload.item_id);
  const quantity = Number(payload.quantity);
  const totalPrice = Number(payload.total_price ?? 0);
  const unitPrice = Number(payload.unit_price ?? item.unit_price ?? 0);
  const channel = String(payload.channel ?? '').trim();
  const movementType = payload.movement_type;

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
  if (totalPrice < 0 || Number.isNaN(totalPrice)) {
    throw new ApiError('Total harga tidak boleh bernilai negatif.', 400);
  }

  const nowIso = new Date().toISOString();

  if (movementType === MOVEMENT_TYPES.STOCK_OUT) {
    if (quantity > item.current_stock) {
      throw new ApiError('Stok tidak mencukupi untuk transaksi ini', 400);
    }

    const availableStocksById = new Map(
      mockStore.items.map((entry) => [entry.id, entry.current_stock]),
    );
    const packagingPlan = getFinishedItemPackagingPlan(item, quantity, availableStocksById);

    const nextFinishedStock = item.current_stock - quantity;
    item.current_stock = nextFinishedStock;
    unhideChannelSuggestion(movementType, channel);

    const parentId = mockStore.nextMovementId++;
    const parentMovement = {
      id: parentId,
      item_id: item.id,
      movement_type: movementType,
      quantity,
      channel,
      unit_price: Number.isFinite(unitPrice) && unitPrice >= 0 ? unitPrice : 0,
      total_price: totalPrice,
      notes: String(payload.notes ?? '').trim(),
      resulting_stock: nextFinishedStock,
      parent_movement_id: null,
      is_auto_packaging: false,
      original_created_at: nowIso,
      created_at: nowIso,
    };

    const childMovements = packagingPlan.map(({ pkgItem, requiredQty, nextPkgStock }) => {
      pkgItem.current_stock = nextPkgStock;
      return {
        id: mockStore.nextMovementId++,
        item_id: pkgItem.id,
        movement_type: MOVEMENT_TYPES.STOCK_OUT,
        quantity: requiredQty,
        channel,
        unit_price: 0,
        total_price: 0,
        notes: `Kemasan otomatis: ${item.name}`,
        resulting_stock: nextPkgStock,
        parent_movement_id: parentId,
        is_auto_packaging: true,
        original_created_at: nowIso,
        created_at: nowIso,
      };
    });

    mockStore.movements.unshift(parentMovement, ...childMovements);
    return enrichMovement(parentMovement);
  }

  const nextStock = item.current_stock + quantity;
  item.current_stock = nextStock;
  unhideChannelSuggestion(movementType, channel);

  const created = {
    id: mockStore.nextMovementId++,
    item_id: item.id,
    movement_type: movementType,
    quantity,
    channel,
    unit_price: Number.isFinite(unitPrice) && unitPrice >= 0 ? unitPrice : 0,
    total_price: totalPrice,
    notes: String(payload.notes ?? '').trim(),
    resulting_stock: nextStock,
    parent_movement_id: null,
    is_auto_packaging: false,
    original_created_at: nowIso,
    created_at: nowIso,
  };

  mockStore.movements.unshift(created);
  return enrichMovement(created);
}

export async function updateMovement(movementId, payload) {
  if (!USE_MOCK) {
    return apiRequest(`/movements/${movementId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  }
  await delay();

  const index = mockStore.movements.findIndex((entry) => entry.id === movementId);
  if (index === -1) {
    throw new ApiError('Data transaksi tidak ditemukan.', 404);
  }
  const existing = mockStore.movements[index];
  if (existing.is_auto_packaging || existing.parent_movement_id) {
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

  const nextItem = findActiveItem(existing.item_id);
  const nextQuantity = Number(payload.quantity);
  const nextType = existing.movement_type;
  const nextChannel = String(payload.channel ?? '').trim();
  const nextTotalPrice = Number(payload.total_price ?? 0);
  const nextUnitPrice = Number(payload.unit_price ?? nextItem.unit_price ?? 0);

  if (!Number.isInteger(nextQuantity) || nextQuantity <= 0) {
    throw new ApiError('Jumlah harus berupa angka bulat positif (> 0).', 400);
  }
  if (!nextChannel) {
    throw new ApiError(
      nextType === MOVEMENT_TYPES.STOCK_IN
        ? 'Supplier wajib diisi.'
        : 'Sumber Order / kanal wajib diisi.',
      400,
    );
  }
  if (nextTotalPrice < 0 || Number.isNaN(nextTotalPrice)) {
    throw new ApiError('Total harga tidak boleh bernilai negatif.', 400);
  }

  // Simulate stock rollback in memory first so validation failures leave mockStore untouched
  const revertedStocksById = new Map(
    mockStore.items.map((entry) => [entry.id, entry.current_stock]),
  );

  const prevMainStock = revertedStocksById.get(existing.item_id);
  if (prevMainStock !== undefined) {
    const revertedMain =
      existing.movement_type === MOVEMENT_TYPES.STOCK_IN
        ? prevMainStock - existing.quantity
        : prevMainStock + existing.quantity;
    revertedStocksById.set(existing.item_id, revertedMain);
  }

  const existingChildren = mockStore.movements.filter(
    (entry) => entry.parent_movement_id === existing.id,
  );
  for (const child of existingChildren) {
    const currentChildItemStock = revertedStocksById.get(child.item_id);
    if (currentChildItemStock !== undefined) {
      revertedStocksById.set(child.item_id, currentChildItemStock + child.quantity);
    }
  }

  const baseNextItemStock = revertedStocksById.get(nextItem.id) ?? nextItem.current_stock;
  let finalNextItemStock = baseNextItemStock;
  let packagingPlan = [];

  if (nextType === MOVEMENT_TYPES.STOCK_OUT) {
    if (nextQuantity > Math.max(0, baseNextItemStock) || baseNextItemStock - nextQuantity < 0) {
      throw new ApiError('Stok tidak mencukupi untuk transaksi ini', 400);
    }
    packagingPlan = getFinishedItemPackagingPlan(nextItem, nextQuantity, revertedStocksById);
    finalNextItemStock = baseNextItemStock - nextQuantity;
  } else {
    finalNextItemStock = baseNextItemStock + nextQuantity;
    if (finalNextItemStock < 0) {
      throw new ApiError('Stok tidak mencukupi untuk perubahan transaksi ini', 400);
    }
  }

  // Commit all stock mutations atomically after all validations pass
  for (const [itemId, revertedStockVal] of revertedStocksById.entries()) {
    const targetItem = mockStore.items.find((entry) => entry.id === itemId);
    if (targetItem) {
      targetItem.current_stock = revertedStockVal;
    }
  }

  nextItem.current_stock = finalNextItemStock;
  const nowIso = new Date().toISOString();
  unhideChannelSuggestion(nextType, nextChannel);

  const preservedOriginTime = existing.original_created_at ?? existing.created_at;

  const updatedParent = {
    ...existing,
    item_id: nextItem.id,
    movement_type: nextType,
    quantity: nextQuantity,
    channel: nextChannel,
    unit_price: Number.isFinite(nextUnitPrice) && nextUnitPrice >= 0 ? nextUnitPrice : 0,
    total_price: nextTotalPrice,
    notes: String(payload.notes ?? '').trim(),
    resulting_stock: finalNextItemStock,
    parent_movement_id: null,
    is_auto_packaging: false,
    original_created_at: preservedOriginTime,
    created_at: nowIso,
  };

  mockStore.movements = mockStore.movements.filter(
    (entry) => entry.id !== existing.id && entry.parent_movement_id !== existing.id,
  );

  const newChildren =
    nextType === MOVEMENT_TYPES.STOCK_OUT
      ? packagingPlan.map(({ pkgItem, requiredQty, nextPkgStock }) => {
          pkgItem.current_stock = nextPkgStock;
          return {
            id: mockStore.nextMovementId++,
            item_id: pkgItem.id,
            movement_type: MOVEMENT_TYPES.STOCK_OUT,
            quantity: requiredQty,
            channel: nextChannel,
            unit_price: 0,
            total_price: 0,
            notes: `Kemasan otomatis: ${nextItem.name}`,
            resulting_stock: nextPkgStock,
            parent_movement_id: updatedParent.id,
            is_auto_packaging: true,
            original_created_at: preservedOriginTime,
            created_at: nowIso,
          };
        })
      : [];

  mockStore.movements.unshift(updatedParent, ...newChildren);
  return enrichMovement(updatedParent);
}

export async function deleteMovement(movementId) {
  if (!USE_MOCK) {
    return apiRequest(`/movements/${movementId}`, { method: 'DELETE' });
  }
  await delay();
  const index = mockStore.movements.findIndex((entry) => entry.id === movementId);
  if (index === -1) {
    throw new ApiError('Data transaksi tidak ditemukan.', 404);
  }
  const target = mockStore.movements[index];
  if (target.is_auto_packaging || target.parent_movement_id) {
    throw new ApiError(
      'Transaksi kemasan otomatis mengikuti transaksi Barang Jadi induknya.',
      400,
    );
  }

  const item = mockStore.items.find((entry) => entry.id === target.item_id);
  if (isStockInDeleteLocked(target, item)) {
    throw new ApiError(
      'Transaksi Stock-In ini tidak dapat dihapus karena item sudah memiliki transaksi Stock-Out setelahnya.',
      400,
    );
  }
  if (item) {
    const adjusted =
      target.movement_type === MOVEMENT_TYPES.STOCK_IN
        ? item.current_stock - target.quantity
        : item.current_stock + target.quantity;
    item.current_stock = Math.max(0, adjusted);
  }

  const childMovements = mockStore.movements.filter(
    (entry) => entry.parent_movement_id === target.id,
  );
  for (const child of childMovements) {
    const pkgItem = mockStore.items.find((entry) => entry.id === child.item_id);
    if (pkgItem) {
      pkgItem.current_stock += child.quantity;
    }
  }

  mockStore.movements = mockStore.movements.filter(
    (entry) => entry.id !== movementId && entry.parent_movement_id !== movementId,
  );
  return { id: movementId, deleted: true };
}

export async function getOpnames() {
  if (!USE_MOCK) {
    return apiRequest('/opnames');
  }
  await delay();
  return [...mockStore.opnames]
    .sort((a, b) => new Date(b.audited_at) - new Date(a.audited_at))
    .map(enrichOpname);
}

export async function getOpnamesForExport({ month, year }) {
  if (!USE_MOCK) {
    const params = new URLSearchParams({ year: String(year) });
    if (month !== ALL_MONTHS_FILTER) {
      params.set('month', String(month));
    }
    return apiRequest(`/opnames?${params.toString()}`);
  }

  const allOpnames = await getOpnames();
  return allOpnames.filter((entry) => {
    const { month: entryMonth, year: entryYear } = getJakartaMonthYear(entry.audited_at);
    const matchesYear = String(entryYear) === String(year);
    const matchesMonth =
      month === ALL_MONTHS_FILTER || String(entryMonth) === String(month);
    return matchesYear && matchesMonth;
  });
}

export async function createOpname(payload) {
  if (!USE_MOCK) {
    return apiRequest('/opnames', { method: 'POST', body: JSON.stringify(payload) });
  }
  await delay();
  const item = findActiveItem(payload.item_id);
  if (
    payload.actual_stock === '' ||
    payload.actual_stock === null ||
    payload.actual_stock === undefined
  ) {
    throw new ApiError('Stok aktual wajib diisi.', 400);
  }
  const actualStock = Number(payload.actual_stock);
  const reason = String(payload.reason ?? '').trim();

  if (!Number.isInteger(actualStock) || actualStock < 0) {
    throw new ApiError('Stok fisik tidak boleh bernilai negatif.', 400);
  }

  const systemStock = item.current_stock;
  const difference = actualStock - systemStock;
  item.current_stock = actualStock;
  const nowIso = new Date().toISOString();

  const created = {
    id: mockStore.nextOpnameId++,
    item_id: item.id,
    system_stock: systemStock,
    actual_stock: actualStock,
    difference,
    reason,
    original_audited_at: nowIso,
    audited_at: nowIso,
  };
  mockStore.opnames.unshift(created);
  return enrichOpname(created);
}

export async function updateOpname(opnameId, payload) {
  if (!USE_MOCK) {
    return apiRequest(`/opnames/${opnameId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  }
  await delay();
  const index = mockStore.opnames.findIndex((entry) => entry.id === opnameId);
  if (index === -1) {
    throw new ApiError('Data stock opname tidak ditemukan.', 404);
  }
  const existing = mockStore.opnames[index];
  if (payload.item_id !== undefined && Number(payload.item_id) !== existing.item_id) {
    throw new ApiError('Nama item tidak dapat diubah saat mengedit stock opname.', 400);
  }

  const item = findActiveItem(existing.item_id);
  if (
    payload.actual_stock === '' ||
    payload.actual_stock === null ||
    payload.actual_stock === undefined
  ) {
    throw new ApiError('Stok aktual wajib diisi.', 400);
  }
  const actualStock = Number(payload.actual_stock);
  const reason = String(payload.reason ?? '').trim();

  if (!Number.isInteger(actualStock) || actualStock < 0) {
    throw new ApiError('Stok fisik tidak boleh bernilai negatif.', 400);
  }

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

  item.current_stock = nextCurrentStock;

  const updated = {
    ...existing,
    actual_stock: actualStock,
    difference: nextDifference,
    reason,
    updated_at: new Date().toISOString(),
  };
  mockStore.opnames[index] = updated;
  return enrichOpname(updated);
}

export async function deleteOpname(opnameId) {
  if (!USE_MOCK) {
    return apiRequest(`/opnames/${opnameId}`, { method: 'DELETE' });
  }
  await delay();
  const index = mockStore.opnames.findIndex((entry) => entry.id === opnameId);
  if (index === -1) {
    throw new ApiError('Data stock opname tidak ditemukan.', 404);
  }
   const target = mockStore.opnames[index];
  const item = mockStore.items.find((entry) => entry.id === target.item_id);

  if (isOpnameDeleteLocked(target, item)) {
    throw new ApiError(
      'Data stock opname ini tidak dapat dihapus karena stok hasil penyesuaian sudah terpakai.',
      400,
    );
  }

  if (item) {
    const revertedStock = item.current_stock - target.difference;
    if (revertedStock < 0) {
      throw new ApiError(
        'Penghapusan dibatalkan karena akan menyebabkan stok item menjadi negatif.',
        400,
      );
    }
    item.current_stock = revertedStock;
  }

  mockStore.opnames.splice(index, 1);
  return { id: opnameId, deleted: true };
}
