export const STOCK_STATUS = {
  SAFE: 'Safe',
  NEED_ATTENTION: 'Need Attention',
  RESTOCK_PRIORITY: 'Restock Priority',
};

const NEED_ATTENTION_MULTIPLIER = 1.3;

const STATUS_BADGE_MAP = {
  [STOCK_STATUS.SAFE]: 'bg-emerald-100 text-emerald-700 border-emerald-200',
  [STOCK_STATUS.NEED_ATTENTION]: 'bg-amber-100 text-amber-700 border-amber-200',
  [STOCK_STATUS.RESTOCK_PRIORITY]: 'bg-red-100 text-red-700 border-red-200',
};

/**
 * Fallback threshold rule used during M2 before ML inference endpoint is connected in M3.
 */
export function computeFallbackStatus(currentStock, minStock) {
  if (currentStock <= minStock) {
    return STOCK_STATUS.RESTOCK_PRIORITY;
  }
  if (currentStock <= Math.ceil(minStock * NEED_ATTENTION_MULTIPLIER)) {
    return STOCK_STATUS.NEED_ATTENTION;
  }
  return STOCK_STATUS.SAFE;
}

export function getStatusBadgeClasses(status) {
  return STATUS_BADGE_MAP[status] ?? 'bg-gray-100 text-gray-700 border-gray-200';
}

