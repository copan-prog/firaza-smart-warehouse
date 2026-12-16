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

const INITIAL_ITEMS = [
  {
    id: 1,
    sku: 'BJ-001',
    name: 'Handuk Bordir',
    category: ITEM_CATEGORIES.FINISHED_GOODS,
    unit: 'pcs',
    initial_stock: 120,
    current_stock: 84,
    min_stock: 30,
    supplier: 'Supplier Tekstil Utama',
    unit_price: 95000,
    is_active: true,
    created_at: '2024-11-30T07:30:00+07:00',
  },
  {
    id: 2,
    sku: 'BJ-002',
    name: 'Sajadah',
    category: ITEM_CATEGORIES.FINISHED_GOODS,
    unit: 'pcs',
    initial_stock: 95,
    current_stock: 18,
    min_stock: 30,
    supplier: 'Supplier Tekstil Utama',
    unit_price: 110000,
    is_active: true,
    created_at: '2024-11-30T07:30:00+07:00',
  },
  {
    id: 3,
    sku: 'BK-001',
    name: 'Box Hampers',
    category: ITEM_CATEGORIES.PACKAGING_MATERIAL,
    unit: 'pcs',
    initial_stock: 140,
    current_stock: 12,
    min_stock: 40,
    supplier: 'Supplier Kemasan Jaya',
    unit_price: 30000,
    is_active: true,
    created_at: '2024-11-30T07:30:00+07:00',
  },
  {
    id: 4,
    sku: 'BK-002',
    name: 'Pita Satin',
    category: ITEM_CATEGORIES.PACKAGING_MATERIAL,
    unit: 'pcs',
    initial_stock: 90,
    current_stock: 8,
    min_stock: 20,
    supplier: 'Supplier Kemasan Jaya',
    unit_price: 12000,
    is_active: true,
    created_at: '2024-11-30T07:30:00+07:00',
  },
  {
    id: 5,
    sku: 'BK-003',
    name: 'Paper Bag',
    category: ITEM_CATEGORIES.PACKAGING_MATERIAL,
    unit: 'pcs',
    initial_stock: 90,
    current_stock: 28,
    min_stock: 25,
    supplier: 'Supplier Kemasan Jaya',
    unit_price: 12000,
    is_active: true,
    created_at: '2024-11-30T07:30:00+07:00',
  },
  {
    id: 6,
    sku: 'BJ-003',
    name: 'Kartu Ucapan',
    category: ITEM_CATEGORIES.FINISHED_GOODS,
    unit: 'pcs',
    initial_stock: 150,
    current_stock: 55,
    min_stock: 50,
    supplier: 'Supplier Percetakan Mandiri',
    unit_price: 5000,
    is_active: true,
    created_at: '2024-11-30T07:30:00+07:00',
  },
  {
    id: 7,
    sku: 'BJ-004',
    name: 'Handuk Mandi',
    category: ITEM_CATEGORIES.FINISHED_GOODS,
    unit: 'pcs',
    initial_stock: 140,
    current_stock: 120,
    min_stock: 40,
    supplier: 'Supplier Tekstil Utama',
    unit_price: 70000,
    is_active: true,
    created_at: '2024-11-30T07:30:00+07:00',
  },
  {
    id: 8,
    sku: 'BJ-005',
    name: 'Pouch Kanvas',
    category: ITEM_CATEGORIES.FINISHED_GOODS,
    unit: 'pcs',
    initial_stock: 85,
    current_stock: 60,
    min_stock: 20,
    supplier: 'Supplier Konveksi Nusantara',
    unit_price: 35000,
    is_active: true,
    created_at: '2024-11-30T07:30:00+07:00',
  },
];

const INITIAL_PACKAGING_MAP = [
  { id: 1, finished_item_id: 1, packaging_item_id: 3, qty_per_unit: 1 },
  { id: 2, finished_item_id: 1, packaging_item_id: 4, qty_per_unit: 1 },
  { id: 3, finished_item_id: 2, packaging_item_id: 3, qty_per_unit: 1 },
  { id: 4, finished_item_id: 2, packaging_item_id: 5, qty_per_unit: 1 },
];

const INITIAL_MOVEMENTS = [
  {
    id: 101,
    item_id: 1,
    movement_type: MOVEMENT_TYPES.STOCK_OUT,
    quantity: 8,
    channel: 'Shopee',
    total_price: 1096000,
    notes: '#SHP-1125',
    resulting_stock: 84,
    parent_movement_id: null,
    is_auto_packaging: false,
    created_at: '2026-11-15T09:20:00+07:00',
  },
  {
    id: 102,
    item_id: 3,
    movement_type: MOVEMENT_TYPES.STOCK_OUT,
    quantity: 8,
    channel: 'Shopee',
    total_price: 0,
    notes: 'Kemasan otomatis: Handuk Bordir',
    resulting_stock: 12,
    parent_movement_id: 101,
    is_auto_packaging: true,
    created_at: '2026-11-15T09:20:00+07:00',
  },
  {
    id: 104,
    item_id: 4,
    movement_type: MOVEMENT_TYPES.STOCK_OUT,
    quantity: 8,
    channel: 'Shopee',
    total_price: 0,
    notes: 'Kemasan otomatis: Handuk Bordir',
    resulting_stock: 8,
    parent_movement_id: 101,
    is_auto_packaging: true,
    created_at: '2026-11-15T09:20:00+07:00',
  },
  {
    id: 103,
    item_id: 7,
    movement_type: MOVEMENT_TYPES.STOCK_IN,
    quantity: 60,
    channel: 'Supplier',
    total_price: 4200000,
    notes: 'PO-2026-041',
    resulting_stock: 120,
    parent_movement_id: null,
    is_auto_packaging: false,
    created_at: '2026-11-14T16:10:00+07:00',
  },
  {
    id: 105,
    item_id: 2,
    movement_type: MOVEMENT_TYPES.STOCK_OUT,
    quantity: 5,
    channel: 'Website',
    total_price: 760000,
    notes: '#WEB-0319',
    resulting_stock: 18,
    parent_movement_id: null,
    is_auto_packaging: false,
    created_at: '2026-11-13T11:05:00+07:00',
  },
  {
    id: 107,
    item_id: 3,
    movement_type: MOVEMENT_TYPES.STOCK_OUT,
    quantity: 5,
    channel: 'Website',
    total_price: 0,
    notes: 'Kemasan otomatis: Sajadah',
    resulting_stock: 20,
    parent_movement_id: 105,
    is_auto_packaging: true,
    created_at: '2026-11-13T11:05:00+07:00',
  },
  {
    id: 108,
    item_id: 5,
    movement_type: MOVEMENT_TYPES.STOCK_OUT,
    quantity: 5,
    channel: 'Website',
    total_price: 0,
    notes: 'Kemasan otomatis: Sajadah',
    resulting_stock: 28,
    parent_movement_id: 105,
    is_auto_packaging: true,
    created_at: '2026-11-13T11:05:00+07:00',
  },
  {
    id: 106,
    item_id: 5,
    movement_type: MOVEMENT_TYPES.STOCK_IN,
    quantity: 30,
    channel: 'Supplier',
    total_price: 360000,
    notes: 'PO-2026-039',
    resulting_stock: 33,
    parent_movement_id: null,
    is_auto_packaging: false,
    created_at: '2026-10-28T10:15:00+07:00',
  },
];

const INITIAL_OPNAMES = [
  {
    id: 1,
    item_id: 3,
    system_stock: 14,
    actual_stock: 12,
    difference: -2,
    reason: '2 box penyok saat penyimpanan',
    audited_at: '2026-11-14T10:15:00+07:00',
  },
  {
    id: 2,
    item_id: 8,
    system_stock: 58,
    actual_stock: 60,
    difference: 2,
    reason: 'Retur belum tercatat',
    audited_at: '2026-11-12T09:00:00+07:00',
  },
  {
    id: 3,
    item_id: 7,
    system_stock: 120,
    actual_stock: 120,
    difference: 0,
    reason: 'Sesuai hasil hitung',
    audited_at: '2026-11-10T11:30:00+07:00',
  },
];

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

export const mockStore = {
  items: structuredClone(INITIAL_ITEMS),
  packagingMap: structuredClone(INITIAL_PACKAGING_MAP),
  movements: structuredClone(INITIAL_MOVEMENTS),
  opnames: structuredClone(INITIAL_OPNAMES),
  hiddenChannels: loadHiddenChannels(),
  nextItemId: 9,
  nextPackagingMapId: 5,
  nextMovementId: 109,
  nextOpnameId: 4,
};

