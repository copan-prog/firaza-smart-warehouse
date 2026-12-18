import { STOCK_STATUS, computeFallbackStatus } from '../utils/statusMapper';
import { ApiError, apiRequest } from './apiClient';
import { ITEM_CATEGORIES, MOVEMENT_TYPES, mockStore } from './mockStore';

export { ITEM_CATEGORIES };

const USE_MOCK = import.meta.env.VITE_USE_MOCK !== 'false';
const MOCK_DELAY_MS = 180;
const SKU_PADDING_LENGTH = 3;

export function generateNextSku(category, items = []) {
  const prefix = category === ITEM_CATEGORIES.PACKAGING_MATERIAL ? 'BK' : 'BJ';
  const pattern = new RegExp(`^${prefix}-(\\d+)$`, 'i');
  const sourceItems = items.length > 0 ? items : mockStore.items.filter((item) => item.is_active);
  let maxSequence = 0;

  for (const item of sourceItems) {
    const match = String(item.sku ?? '').trim().match(pattern);
    if (match) {
      const sequenceNumber = Number(match[1]);
      if (sequenceNumber > maxSequence) {
        maxSequence = sequenceNumber;
      }
    }
  }

  let candidateNumber = maxSequence + 1;
  let candidateSku = `${prefix}-${String(candidateNumber).padStart(SKU_PADDING_LENGTH, '0')}`;
  const activeSkuSet = new Set(
    sourceItems.map((item) => String(item.sku ?? '').trim().toUpperCase()),
  );

  while (activeSkuSet.has(candidateSku)) {
    candidateNumber += 1;
    candidateSku = `${prefix}-${String(candidateNumber).padStart(SKU_PADDING_LENGTH, '0')}`;
  }

  return candidateSku;
}

export function getSupplierOptions(items = []) {
  const sourceItems = items.length > 0 ? items : mockStore.items.filter((item) => item.is_active);
  const uniqueSuppliers = new Set();

  for (const item of sourceItems) {
    const supplierName = String(item.supplier ?? '').trim();
    if (supplierName) {
      uniqueSuppliers.add(supplierName);
    }
  }

  return Array.from(uniqueSuppliers).sort((a, b) => a.localeCompare(b, 'id'));
}

function delay(ms = MOCK_DELAY_MS) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function enrichItem(item) {
  const packagingRequirements =
    item.category === ITEM_CATEGORIES.FINISHED_GOODS
      ? mockStore.packagingMap
          .filter((entry) => entry.finished_item_id === item.id)
          .map((entry) => {
            const pkg = mockStore.items.find(
              (candidate) => candidate.id === entry.packaging_item_id && candidate.is_active,
            );
            if (!pkg) return null;
            return {
              packaging_item_id: pkg.id,
              packaging_name: pkg.name,
              packaging_unit: pkg.unit ?? 'pcs',
              packaging_unit_price: pkg.unit_price ?? 0,
              packaging_current_stock: pkg.current_stock ?? 0,
              qty_per_unit: entry.qty_per_unit,
            };
          })
          .filter(Boolean)
      : [];

  const packagingCostPerUnit = packagingRequirements.reduce(
    (sum, req) => sum + req.packaging_unit_price * req.qty_per_unit,
    0,
  );
  const packagedUnitPrice = (Number(item.unit_price) || 0) + packagingCostPerUnit;

  const packagingCount = packagingRequirements.length;
  const usedInPackagingCount = mockStore.packagingMap.filter(
    (entry) => entry.packaging_item_id === item.id,
  ).length;

  return {
    ...item,
    ai_status: computeFallbackStatus(item.current_stock, item.min_stock),
    packaging_count: packagingCount,
    packaging_requirements: packagingRequirements,
    packaged_unit_price: packagedUnitPrice,
    used_in_packaging_count: usedInPackagingCount,
    has_packaging_relation: packagingCount > 0 || usedInPackagingCount > 0,
  };
}

function validateItemPayload(payload, editingId = null) {
  const sku = String(payload.sku ?? '').trim().toUpperCase();
  const name = String(payload.name ?? '').trim();
  const unit = String(payload.unit ?? '').trim();

  if (!sku) {
    throw new ApiError('SKU wajib diisi.', 400);
  }
  if (!name) {
    throw new ApiError('Nama item wajib diisi.', 400);
  }
  if (
    payload.category !== ITEM_CATEGORIES.FINISHED_GOODS &&
    payload.category !== ITEM_CATEGORIES.PACKAGING_MATERIAL
  ) {
    throw new ApiError('Kategori item tidak valid.', 400);
  }
  if (!unit) {
    throw new ApiError('Satuan unit wajib diisi.', 400);
  }

  const minStockRaw = payload.min_stock;
  if (minStockRaw === '' || minStockRaw === null || minStockRaw === undefined) {
    throw new ApiError('Batas stok minimum tidak valid', 400);
  }
  const minStock = Number(minStockRaw);
  if (!Number.isInteger(minStock) || minStock < 0) {
    throw new ApiError('Batas stok minimum tidak valid', 400);
  }

  const currentStock = Number(payload.current_stock ?? payload.initial_stock ?? 0);
  if (!Number.isInteger(currentStock) || currentStock < 0) {
    throw new ApiError('Stok tidak boleh bernilai negatif.', 400);
  }

  const supplier = String(payload.supplier ?? '').trim();
  const unitPrice = Number(payload.unit_price ?? 0);
  if (!Number.isInteger(unitPrice) || unitPrice < 0) {
    throw new ApiError('Harga satuan tidak valid.', 400);
  }

  const duplicateSku = mockStore.items.some(
    (item) => item.is_active && item.sku.toUpperCase() === sku && item.id !== editingId,
  );
  if (duplicateSku) {
    throw new ApiError(`SKU "${sku}" sudah digunakan oleh item aktif.`, 409);
  }

  return {
    sku,
    name,
    category: payload.category,
    unit,
    minStock,
    currentStock,
    supplier,
    unitPrice,
  };
}

export async function getItems() {
  if (!USE_MOCK) {
    return apiRequest('/items');
  }
  await delay();
  return mockStore.items.filter((item) => item.is_active).map(enrichItem);
}

export async function createItem(payload) {
  if (!USE_MOCK) {
    return apiRequest('/items', { method: 'POST', body: JSON.stringify(payload) });
  }
  await delay();
  const validated = validateItemPayload(payload);
  const newItem = {
    id: mockStore.nextItemId++,
    sku: validated.sku,
    name: validated.name,
    category: validated.category,
    unit: validated.unit,
    initial_stock: validated.currentStock,
    current_stock: validated.currentStock,
    min_stock: validated.minStock,
    supplier: validated.supplier,
    unit_price: validated.unitPrice,
    is_active: true,
    created_at: new Date().toISOString(),
  };
  mockStore.items.unshift(newItem);
  return enrichItem(newItem);
}

export async function updateItem(itemId, payload) {
  if (!USE_MOCK) {
    return apiRequest(`/items/${itemId}`, { method: 'PUT', body: JSON.stringify(payload) });
  }
  await delay();
  const index = mockStore.items.findIndex((item) => item.id === itemId && item.is_active);
  if (index === -1) {
    throw new ApiError('Item tidak ditemukan.', 404);
  }
  const existing = mockStore.items[index];
  if (payload.category && payload.category !== existing.category) {
    const hasRelation = mockStore.packagingMap.some(
      (entry) => entry.finished_item_id === itemId || entry.packaging_item_id === itemId,
    );
    if (hasRelation) {
      throw new ApiError(
        'Kategori tidak dapat diubah karena item masih terhubung pada relasi kemasan.',
        400,
      );
    }
  }
  const validated = validateItemPayload(
    { ...existing, ...payload, current_stock: existing.current_stock },
    itemId,
  );

  const updated = {
    ...existing,
    sku: validated.sku,
    name: validated.name,
    category: validated.category,
    unit: validated.unit,
    min_stock: validated.minStock,
    current_stock: existing.current_stock,
    supplier: validated.supplier,
    unit_price: validated.unitPrice,
  };
  mockStore.items[index] = updated;
  return enrichItem(updated);
}

export async function deleteItem(itemId) {
  if (!USE_MOCK) {
    return apiRequest(`/items/${itemId}`, { method: 'DELETE' });
  }
  await delay();
  const target = mockStore.items.find((item) => item.id === itemId && item.is_active);
  if (!target) {
    throw new ApiError('Item tidak ditemukan.', 404);
  }
  target.is_active = false;
  target.deleted_at = new Date().toISOString();
  mockStore.packagingMap = mockStore.packagingMap.filter(
    (entry) => entry.finished_item_id !== itemId && entry.packaging_item_id !== itemId,
  );
  return { id: itemId, deleted: true };
}

export async function getPackagingMappings(finishedItemId) {
  if (!USE_MOCK) {
    return apiRequest(`/items/${finishedItemId}/packaging`);
  }
  await delay(100);
  return mockStore.packagingMap
    .filter((entry) => entry.finished_item_id === finishedItemId)
    .map((entry) => {
      const pkg = mockStore.items.find((item) => item.id === entry.packaging_item_id);
      return {
        ...entry,
        packaging_name: pkg?.name ?? '-',
        packaging_sku: pkg?.sku ?? '-',
        packaging_stock: pkg?.current_stock ?? 0,
        packaging_unit: pkg?.unit ?? 'pcs',
        packaging_unit_price: pkg?.unit_price ?? 0,
      };
    });
}

export async function savePackagingMappings(finishedItemId, mappings) {
  if (!USE_MOCK) {
    return apiRequest(`/items/${finishedItemId}/packaging`, {
      method: 'PUT',
      body: JSON.stringify({ mappings }),
    });
  }
  await delay();
  const seenPackagingIds = new Set();
  const validRows = mappings.filter((row) => {
    const pkgId = Number(row.packaging_item_id);
    const qty = Number(row.qty_per_unit);
    if (pkgId <= 0 || qty <= 0 || !Number.isInteger(qty) || seenPackagingIds.has(pkgId)) {
      return false;
    }
    seenPackagingIds.add(pkgId);
    return true;
  });
  mockStore.packagingMap = mockStore.packagingMap.filter(
    (entry) => entry.finished_item_id !== finishedItemId,
  );
  for (const row of validRows) {
    mockStore.packagingMap.push({
      id: mockStore.nextPackagingMapId++,
      finished_item_id: finishedItemId,
      packaging_item_id: Number(row.packaging_item_id),
      qty_per_unit: Number(row.qty_per_unit),
    });
  }
  return getPackagingMappings(finishedItemId);
}

const DAYS_WINDOW_30 = 30;
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const PRIORITY_REASON_DELAY_MS = 80;
const PERCENT_SCALE = 100;

function formatMetricNumber(value) {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function getMockReferenceNowMs() {
  const nowMs = Date.now();
  const hasRecentMovement = mockStore.movements.some(
    (movement) => new Date(movement.created_at).getTime() >= nowMs - DAYS_WINDOW_30 * MS_PER_DAY,
  );
  if (hasRecentMovement || mockStore.movements.length === 0) {
    return nowMs;
  }
  // Anchor ke timestamp transaksi terbaru pada seed data agar metrik 30 hari tidak kedaluwarsa sebelum ada transaksi baru
  return mockStore.movements.reduce(
    (latestMs, movement) => Math.max(latestMs, new Date(movement.created_at).getTime()),
    0,
  );
}

export function computeItemSupplyMetrics(item, referenceNowMs = getMockReferenceNowMs()) {
  const pctOfMinStock =
    item.min_stock > 0
      ? Math.round((item.current_stock / item.min_stock) * PERCENT_SCALE)
      : item.current_stock > 0
        ? PERCENT_SCALE
        : 0;

  const cutoffMs = referenceNowMs - DAYS_WINDOW_30 * MS_PER_DAY;
  const totalOut30d = mockStore.movements
    .filter(
      (movement) =>
        movement.item_id === item.id &&
        movement.movement_type === MOVEMENT_TYPES.STOCK_OUT &&
        new Date(movement.created_at).getTime() >= cutoffMs,
    )
    .reduce((sum, movement) => sum + Number(movement.quantity || 0), 0);

  const avgDailyOut30d = totalOut30d > 0 ? Number((totalOut30d / DAYS_WINDOW_30).toFixed(1)) : 0;
  let daysOfSupply = null;
  if (item.current_stock === 0) {
    daysOfSupply = 0;
  } else if (avgDailyOut30d > 0) {
    daysOfSupply = Math.max(1, Math.round(item.current_stock / avgDailyOut30d));
  }

  const dailyOutLabel =
    avgDailyOut30d > 0
      ? `${formatMetricNumber(avgDailyOut30d)} ${item.unit} / hari`
      : `0 ${item.unit} / hari`;
  const daysOfSupplyLabel = daysOfSupply !== null ? `${daysOfSupply} hari` : 'Belum ada data';

  return {
    pctOfMinStock,
    avgDailyOut30d,
    daysOfSupply,
    dailyOutLabel,
    daysOfSupplyLabel,
  };
}

function buildPackagingRelationText(item, status) {
  if (item.category === ITEM_CATEGORIES.PACKAGING_MATERIAL) {
    const linkedFinishedItems = mockStore.packagingMap
      .filter((entry) => entry.packaging_item_id === item.id)
      .map((entry) => {
        const finished = mockStore.items.find(
          (candidate) => candidate.id === entry.finished_item_id && candidate.is_active,
        );
        return finished ? { ...finished, qty_per_unit: entry.qty_per_unit } : null;
      })
      .filter(Boolean);

    if (linkedFinishedItems.length === 0) {
      return `${item.name} belum terhubung dengan paket Barang Jadi mana pun.`;
    }

    const finishedNames = linkedFinishedItems.map((entry) => entry.name).join(', ');
    if (status === STOCK_STATUS.SAFE) {
      return `${item.name} digunakan oleh ${finishedNames}. Ketersediaan ${item.current_stock} ${item.unit} saat ini mencukupi untuk mendukung persiapan paket.`;
    }
    return `${item.name} digunakan oleh ${finishedNames}. Ketersediaan ${item.current_stock} ${item.unit} dapat membatasi jumlah paket yang dapat disiapkan.`;
  }

  const linkedPackages = mockStore.packagingMap
    .filter((entry) => entry.finished_item_id === item.id)
    .map((entry) => {
      const pkg = mockStore.items.find(
        (candidate) => candidate.id === entry.packaging_item_id && candidate.is_active,
      );
      if (!pkg) return null;
      const possiblePacks = Math.floor(pkg.current_stock / entry.qty_per_unit);
      return {
        name: pkg.name,
        possiblePacks,
      };
    })
    .filter(Boolean);

  if (linkedPackages.length === 0) {
    return `${item.name} belum memiliki relasi bahan kemasan.`;
  }

  const packageNames = linkedPackages.map((entry) => entry.name).join(', ');
  const bottleneck = linkedPackages.reduce((minEntry, entry) =>
    entry.possiblePacks < minEntry.possiblePacks ? entry : minEntry,
  );

  return `${item.name} memerlukan komponen ${packageNames}. Kapasitas rakit maksimal saat ini ${bottleneck.possiblePacks} paket (dibatasi oleh ${bottleneck.name}).`;
}

export async function getItemPriorityReason(itemId) {
  if (!USE_MOCK) {
    return apiRequest(`/items/${itemId}/priority-reason`);
  }
  // Simulasi rule-based sementara selama backend ai_predictions_log belum terhubung
  await delay(PRIORITY_REASON_DELAY_MS);
  const item = mockStore.items.find((entry) => entry.id === itemId && entry.is_active);
  if (!item) {
    throw new ApiError('Item tidak ditemukan.', 404);
  }

  const status = computeFallbackStatus(item.current_stock, item.min_stock);
  const {
    pctOfMinStock,
    avgDailyOut30d,
    daysOfSupply,
    dailyOutLabel,
    daysOfSupplyLabel,
  } = computeItemSupplyMetrics(item);

  const rateSuffix =
    avgDailyOut30d > 0 && daysOfSupply !== null
      ? ` Dengan laju keluar ${formatMetricNumber(avgDailyOut30d)} ${item.unit} per hari, persediaan diperkirakan bertahan sekitar ${daysOfSupply} hari.`
      : ' Belum terdapat transaksi keluar dalam 30 hari terakhir.';

  let reasonText = '';
  let recommendationText = '';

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

  return {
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
    packagingRelationText: buildPackagingRelationText(item, status),
    recommendationText,
  };
}

