export const ITEM_CATEGORIES = {
  FINISHED_GOODS: 'Barang Jadi',
  PACKAGING_MATERIAL: 'Bahan Kemasan',
};

export const MOVEMENT_TYPES = {
  STOCK_IN: 'Stock-In',
  STOCK_OUT: 'Stock-Out',
};

export const STOCK_STATUS = {
  SAFE: 'Safe',
  NEED_ATTENTION: 'Need Attention',
  RESTOCK_PRIORITY: 'Restock Priority',
};

export const DEFAULT_STOCK_IN_CHANNELS = ['Supplier'];
export const DEFAULT_STOCK_OUT_CHANNELS = ['Shopee', 'TikTok Shop', 'Website', 'WhatsApp'];

export const SHORT_MONTH_LABELS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

export const AUTO_PACKAGING_PREFIX = 'Kemasan otomatis: ';
export const MAX_PG_INT = 2147483647;
const NEED_ATTENTION_MULTIPLIER = 1.3;

export function computeFallbackStatus(currentStock, minStock) {
  if (currentStock <= minStock) {
    return STOCK_STATUS.RESTOCK_PRIORITY;
  }
  if (currentStock <= Math.ceil(minStock * NEED_ATTENTION_MULTIPLIER)) {
    return STOCK_STATUS.NEED_ATTENTION;
  }
  return STOCK_STATUS.SAFE;
}

export function getJakartaDateParts(dateInput = new Date()) {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(date.getTime())) {
    return { year: NaN, month: NaN, day: NaN };
  }

  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = formatter.formatToParts(date);
  const year = Number(parts.find((part) => part.type === 'year')?.value);
  const month = Number(parts.find((part) => part.type === 'month')?.value);
  const day = Number(parts.find((part) => part.type === 'day')?.value);
  return { year, month, day };
}

export function formatMetricNumber(value) {
  const num = Number(value) || 0;
  return Number.isInteger(num) ? String(num) : num.toFixed(1);
}

export function parsePositiveId(rawId, label = 'ID') {
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) {
    return null;
  }
  return id;
}

export function isNonNegativePgInt(value) {
  return Number.isInteger(value) && value >= 0 && value <= MAX_PG_INT;
}

export function isAutoPackagingNote(notes) {
  return String(notes ?? '').startsWith(AUTO_PACKAGING_PREFIX);
}

export function extractParentItemNameFromNote(notes) {
  const text = String(notes ?? '');
  if (!text.startsWith(AUTO_PACKAGING_PREFIX)) {
    return null;
  }
  return text.slice(AUTO_PACKAGING_PREFIX.length).trim() || null;
}
