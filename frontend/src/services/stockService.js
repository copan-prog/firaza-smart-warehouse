import { ApiError, apiRequest } from './apiClient';
import {
  DEFAULT_STOCK_IN_CHANNELS,
  DEFAULT_STOCK_OUT_CHANNELS,
  MOVEMENT_TYPES,
  mockStore,
  saveHiddenChannels,
} from './mockStore';

const USE_MOCK = import.meta.env.VITE_USE_MOCK !== 'false';
const MOCK_DELAY_MS = 180;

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

function enrichMovement(movement) {
  const item = mockStore.items.find((entry) => entry.id === movement.item_id);
  return {
    ...movement,
    item_name: item?.name ?? 'Item Terhapus',
    item_sku: item?.sku ?? '-',
    item_category: item?.category ?? '-',
    item_unit: item?.unit ?? 'pcs',
  };
}

function enrichOpname(opname) {
  const item = mockStore.items.find((entry) => entry.id === opname.item_id);
  return {
    ...opname,
    item_name: item?.name ?? 'Item Terhapus',
    item_sku: item?.sku ?? '-',
    item_unit: item?.unit ?? 'pcs',
  };
}

export async function getMovements() {
  if (!USE_MOCK) {
    return apiRequest('/movements');
  }
  await delay();
  return [...mockStore.movements]
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    .map(enrichMovement);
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

  const hiddenSet = new Set(mockStore.hiddenChannels[movementType] ?? []);
  const uniqueList = Array.from(new Set([...defaults, ...fromMovements]))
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
  const channel = String(payload.channel ?? '').trim();
  const movementType = payload.movement_type;

  if (!Number.isInteger(quantity) || quantity <= 0) {
    throw new ApiError('Kuantitas harus berupa angka bulat positif (> 0).', 400);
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
  if (movementType === MOVEMENT_TYPES.STOCK_OUT && quantity > item.current_stock) {
    throw new ApiError('Stok tidak mencukupi untuk transaksi ini', 400);
  }

  const nextStock =
    movementType === MOVEMENT_TYPES.STOCK_IN
      ? item.current_stock + quantity
      : item.current_stock - quantity;

  item.current_stock = nextStock;
  unhideChannelSuggestion(movementType, channel);

  const created = {
    id: mockStore.nextMovementId++,
    item_id: item.id,
    movement_type: movementType,
    quantity,
    channel,
    total_price: totalPrice,
    notes: String(payload.notes ?? '').trim(),
    resulting_stock: nextStock,
    created_at: new Date().toISOString(),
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
  const item = findActiveItem(payload.item_id ?? existing.item_id);

  const nextQuantity = Number(payload.quantity);
  const nextType = payload.movement_type ?? existing.movement_type;
  const nextChannel = String(payload.channel ?? '').trim();
  const nextTotalPrice = Number(payload.total_price ?? 0);

  if (!Number.isInteger(nextQuantity) || nextQuantity <= 0) {
    throw new ApiError('Kuantitas harus berupa angka bulat positif (> 0).', 400);
  }
  if (!nextChannel) {
    throw new ApiError('Sumber / kanal wajib diisi.', 400);
  }

  // Revert previous stock effect before applying the edited movement
  const revertedStock =
    existing.movement_type === MOVEMENT_TYPES.STOCK_IN
      ? item.current_stock - existing.quantity
      : item.current_stock + existing.quantity;

  if (nextType === MOVEMENT_TYPES.STOCK_OUT && nextQuantity > revertedStock) {
    throw new ApiError('Stok tidak mencukupi untuk transaksi ini', 400);
  }

  const finalStock =
    nextType === MOVEMENT_TYPES.STOCK_IN
      ? revertedStock + nextQuantity
      : revertedStock - nextQuantity;

  if (finalStock < 0) {
    throw new ApiError('Stok tidak mencukupi untuk transaksi ini', 400);
  }

  item.current_stock = finalStock;
  unhideChannelSuggestion(nextType, nextChannel);

  const updated = {
    ...existing,
    item_id: item.id,
    movement_type: nextType,
    quantity: nextQuantity,
    channel: nextChannel,
    total_price: nextTotalPrice,
    notes: String(payload.notes ?? '').trim(),
    resulting_stock: finalStock,
  };
  mockStore.movements[index] = updated;
  return enrichMovement(updated);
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
  const item = mockStore.items.find((entry) => entry.id === target.item_id);
  if (item) {
    const adjusted =
      target.movement_type === MOVEMENT_TYPES.STOCK_IN
        ? item.current_stock - target.quantity
        : item.current_stock + target.quantity;
    item.current_stock = Math.max(0, adjusted);
  }
  mockStore.movements.splice(index, 1);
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

export async function createOpname(payload) {
  if (!USE_MOCK) {
    return apiRequest('/opnames', { method: 'POST', body: JSON.stringify(payload) });
  }
  await delay();
  const item = findActiveItem(payload.item_id);
  const actualStock = Number(payload.actual_stock);
  const reason = String(payload.reason ?? '').trim();

  if (!Number.isInteger(actualStock) || actualStock < 0) {
    throw new ApiError('Stok fisik tidak boleh bernilai negatif.', 400);
  }
  if (!reason) {
    throw new ApiError('Alasan penyesuaian wajib diisi.', 400);
  }

  const systemStock = item.current_stock;
  const difference = actualStock - systemStock;
  item.current_stock = actualStock;

  const created = {
    id: mockStore.nextOpnameId++,
    item_id: item.id,
    system_stock: systemStock,
    actual_stock: actualStock,
    difference,
    reason,
    audited_at: new Date().toISOString(),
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
  const item = findActiveItem(existing.item_id);
  const actualStock = Number(payload.actual_stock);
  const reason = String(payload.reason ?? '').trim();

  if (!Number.isInteger(actualStock) || actualStock < 0) {
    throw new ApiError('Stok fisik tidak boleh bernilai negatif.', 400);
  }
  if (!reason) {
    throw new ApiError('Alasan penyesuaian wajib diisi.', 400);
  }

  const difference = actualStock - existing.system_stock;
  item.current_stock = actualStock;

  const updated = {
    ...existing,
    actual_stock: actualStock,
    difference,
    reason,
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
  mockStore.opnames.splice(index, 1);
  return { id: opnameId, deleted: true };
}

