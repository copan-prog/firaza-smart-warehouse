import itemsCsv from '../../../docs/mock-data/items.csv?raw';
import packagingMapCsv from '../../../docs/mock-data/product_packaging_map.csv?raw';
import stockMovementsCsv from '../../../docs/mock-data/stock_movements.csv?raw';
import stockOpnameCsv from '../../../docs/mock-data/stock_opname.csv?raw';

export const ITEM_CATEGORIES = {
  FINISHED_GOODS: 'Barang Jadi',
  PACKAGING_MATERIAL: 'Bahan Kemasan',
};

export const MOVEMENT_TYPES = {
  STOCK_IN: 'Stock-In',
  STOCK_OUT: 'Stock-Out',
};

export const DEFAULT_STOCK_IN_CHANNELS = ['Supplier'];
export const DEFAULT_STOCK_OUT_CHANNELS = ['Shopee', 'TikTok Shop', 'Website', 'WhatsApp'];

const ITEM_META_BY_SKU = {
  'BJ-001': { supplier: 'Supplier Tekstil Utama', unit_price: 95000 },
  'BJ-002': { supplier: 'Supplier Tekstil Utama', unit_price: 110000 },
  'BK-001': { supplier: 'Supplier Kemasan Jaya', unit_price: 30000 },
  'BK-002': { supplier: 'Supplier Kemasan Jaya', unit_price: 12000 },
  'BK-003': { supplier: 'Supplier Kemasan Jaya', unit_price: 12000 },
  'BJ-003': { supplier: 'Supplier Percetakan Mandiri', unit_price: 5000 },
  'BJ-004': { supplier: 'Supplier Tekstil Utama', unit_price: 70000 },
  'BJ-005': { supplier: 'Supplier Konveksi Nusantara', unit_price: 35000 },
};

function parseCsvRows(csvText) {
  const lines = String(csvText ?? '')
    .trim()
    .split(/\r?\n/);
  if (lines.length < 2) {
    return [];
  }

  const headers = lines[0].split(',').map((header) => header.trim());
  const rows = [];

  for (let index = 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (!line) continue;
    const values = line.split(',');
    const record = {};
    for (let col = 0; col < headers.length; col += 1) {
      record[headers[col]] = (values[col] ?? '').trim();
    }
    rows.push(record);
  }

  return rows;
}

function buildInitialMockData() {
  const itemBySku = new Map();

  const items = parseCsvRows(itemsCsv).map((row, index) => {
    const sku = row.sku.toUpperCase();
    const meta = ITEM_META_BY_SKU[sku] ?? { supplier: '', unit_price: 0 };
    const item = {
      id: index + 1,
      sku,
      name: row.name,
      category: row.category,
      unit: row.unit || 'pcs',
      initial_stock: Number(row.initial_stock) || 0,
      current_stock: Number(row.current_stock) || 0,
      min_stock: Number(row.min_stock) || 0,
      supplier: meta.supplier,
      unit_price: meta.unit_price,
      is_active: true,
      created_at: row.created_at,
    };
    itemBySku.set(sku, item);
    return item;
  });

  const packagingMap = parseCsvRows(packagingMapCsv)
    .map((row, index) => {
      const finishedItem = itemBySku.get(row.finished_sku.toUpperCase());
      const packagingItem = itemBySku.get(row.packaging_sku.toUpperCase());
      if (!finishedItem || !packagingItem) return null;
      return {
        id: index + 1,
        finished_item_id: finishedItem.id,
        packaging_item_id: packagingItem.id,
        qty_per_unit: Number(row.qty_per_unit) || 1,
      };
    })
    .filter(Boolean);

  const movements = parseCsvRows(stockMovementsCsv)
    .map((row, index) => {
      const item = itemBySku.get(row.sku.toUpperCase());
      if (!item) return null;
      const quantity = Number(row.quantity) || 0;
      const unitPrice = Number(item.unit_price) || 0;
      return {
        id: index + 1,
        item_id: item.id,
        movement_type: row.movement_type,
        quantity,
        channel: row.channel,
        unit_price: unitPrice,
        total_price: quantity * unitPrice,
        notes: row.notes,
        resulting_stock: Number(row.resulting_stock) || 0,
        parent_movement_id: null,
        is_auto_packaging: false,
        created_at: row.created_at,
      };
    })
    .filter(Boolean)
    .reverse();

  const opnames = parseCsvRows(stockOpnameCsv)
    .map((row, index) => {
      const item = itemBySku.get(row.sku.toUpperCase());
      if (!item) return null;
      return {
        id: index + 1,
        item_id: item.id,
        system_stock: Number(row.system_stock) || 0,
        actual_stock: Number(row.actual_stock) || 0,
        difference: Number(row.difference) || 0,
        reason: row.reason,
        audited_at: row.audited_at,
      };
    })
    .filter(Boolean)
    .reverse();

  return { items, packagingMap, movements, opnames };
}

const HIDDEN_CHANNELS_STORAGE_KEY = 'firaza_hidden_channels_v1';

function loadHiddenChannels() {
  try {
    const raw = window.localStorage.getItem(HIDDEN_CHANNELS_STORAGE_KEY);
    return raw ? JSON.parse(raw) : { [MOVEMENT_TYPES.STOCK_IN]: [], [MOVEMENT_TYPES.STOCK_OUT]: [] };
  } catch {
    return { [MOVEMENT_TYPES.STOCK_IN]: [], [MOVEMENT_TYPES.STOCK_OUT]: [] };
  }
}

export function saveHiddenChannels(hiddenChannels) {
  try {
    window.localStorage.setItem(HIDDEN_CHANNELS_STORAGE_KEY, JSON.stringify(hiddenChannels));
  } catch {
    // Ignore storage quota errors in restricted environments
  }
}

const initialData = buildInitialMockData();

export const mockStore = {
  items: initialData.items,
  packagingMap: initialData.packagingMap,
  movements: initialData.movements,
  opnames: initialData.opnames,
  hiddenChannels: loadHiddenChannels(),
  nextItemId: initialData.items.length + 1,
  nextPackagingMapId: initialData.packagingMap.length + 1,
  nextMovementId: initialData.movements.length + 1,
  nextOpnameId: initialData.opnames.length + 1,
};
