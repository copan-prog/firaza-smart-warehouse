import { getJakartaDateParts } from '../utils/formatters';
import { STOCK_STATUS, computeFallbackStatus } from '../utils/statusMapper';
import { apiRequest } from './apiClient';
import { computeItemSupplyMetrics } from './itemService';
import { ITEM_CATEGORIES, MOVEMENT_TYPES, mockStore } from './mockStore';

const USE_MOCK = import.meta.env.VITE_USE_MOCK !== 'false';
const MOCK_DELAY_MS = 60;
const REPORT_DELAY_MS = 40;
const DEFAULT_CHART_MAX = 100;
const CHART_SCALE_STEP = 50;
const MIN_FILTER_YEAR = 2020;

const SHORT_MONTH_LABELS = [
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

function delay(ms = MOCK_DELAY_MS) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function computePackagingBottleneckCount(activeItems) {
  const activeItemsById = new Map(activeItems.map((item) => [item.id, item]));
  let bottleneckCount = 0;

  for (const item of activeItems) {
    if (item.category !== ITEM_CATEGORIES.FINISHED_GOODS || item.current_stock <= 0) {
      continue;
    }

    const activeMappings = mockStore.packagingMap.filter((mapping) => {
      if (mapping.finished_item_id !== item.id) return false;
      const pkgItem = activeItemsById.get(mapping.packaging_item_id);
      return Boolean(pkgItem && pkgItem.category === ITEM_CATEGORIES.PACKAGING_MATERIAL);
    });

    if (activeMappings.length === 0) {
      continue;
    }

    const packagingCapacity = activeMappings.reduce((minCapacity, mapping) => {
      const pkgItem = activeItemsById.get(mapping.packaging_item_id);
      const possibleUnits = Math.floor(pkgItem.current_stock / mapping.qty_per_unit);
      return Math.min(minCapacity, possibleUnits);
    }, Number.POSITIVE_INFINITY);

    if (packagingCapacity < item.current_stock) {
      bottleneckCount += 1;
    }
  }

  return bottleneckCount;
}

function buildAvailableYears() {
  const currentJakarta = getJakartaDateParts(new Date().toISOString());
  const yearsSet = new Set();

  for (let year = currentJakarta.year; year >= MIN_FILTER_YEAR; year -= 1) {
    yearsSet.add(year);
  }

  for (const movement of mockStore.movements) {
    const { year } = getJakartaDateParts(movement.created_at);
    if (Number.isInteger(year)) {
      yearsSet.add(year);
    }
  }

  return Array.from(yearsSet).sort((a, b) => b - a);
}

function resolveDefaultReportPeriod() {
  if (mockStore.movements.length === 0) {
    const currentJakarta = getJakartaDateParts(new Date().toISOString());
    return { month: currentJakarta.month, year: currentJakarta.year };
  }

  const latestMovement = mockStore.movements.reduce((latest, candidate) =>
    new Date(candidate.created_at).getTime() > new Date(latest.created_at).getTime()
      ? candidate
      : latest,
  );

  const { month, year } = getJakartaDateParts(latestMovement.created_at);
  return { month, year };
}

function computeChartYAxisMax(dailySeries) {
  const highestDailyValue = dailySeries.reduce(
    (maxVal, entry) => Math.max(maxVal, entry.stockIn, entry.stockOut),
    0,
  );

  if (highestDailyValue <= DEFAULT_CHART_MAX) {
    return DEFAULT_CHART_MAX;
  }

  return Math.ceil(highestDailyValue / CHART_SCALE_STEP) * CHART_SCALE_STEP;
}

function buildMonthlyStockReport(month, year) {
  const numericMonth = Number(month);
  const numericYear = Number(year);
  const daysInMonth = new Date(numericYear, numericMonth, 0).getDate();
  const shortMonth = SHORT_MONTH_LABELS[numericMonth - 1] ?? '';

  const dailyBuckets = Array.from({ length: daysInMonth }, (_, index) => {
    const dayNumber = index + 1;
    return {
      day: dayNumber,
      label: `${dayNumber} ${shortMonth}`,
      stockIn: 0,
      stockOut: 0,
    };
  });

  for (const movement of mockStore.movements) {
    const parts = getJakartaDateParts(movement.created_at);
    if (parts.year !== numericYear || parts.month !== numericMonth) {
      continue;
    }

    const bucket = dailyBuckets[parts.day - 1];
    if (!bucket) continue;

    const quantity = Number(movement.quantity) || 0;
    if (movement.movement_type === MOVEMENT_TYPES.STOCK_IN) {
      bucket.stockIn += quantity;
    } else if (movement.movement_type === MOVEMENT_TYPES.STOCK_OUT) {
      bucket.stockOut += quantity;
    }
  }

  const totalStockIn = dailyBuckets.reduce((sum, entry) => sum + entry.stockIn, 0);
  const totalStockOut = dailyBuckets.reduce((sum, entry) => sum + entry.stockOut, 0);

  return {
    month: numericMonth,
    year: numericYear,
    yAxisMax: computeChartYAxisMax(dailyBuckets),
    totalStockIn,
    totalStockOut,
    days: dailyBuckets,
  };
}

export async function getDashboardOverview() {
  if (!USE_MOCK) {
    return apiRequest('/dashboard/overview');
  }

  await delay();
  const activeItems = mockStore.items.filter((item) => item.is_active);

  let restockPriorityCount = 0;
  let needAttentionCount = 0;
  const restockPriorityItems = [];

  for (const item of activeItems) {
    const status = computeFallbackStatus(item.current_stock, item.min_stock);
    if (status === STOCK_STATUS.RESTOCK_PRIORITY) {
      restockPriorityCount += 1;
      const metrics = computeItemSupplyMetrics(item);
      const stockRatio =
        item.min_stock > 0 ? item.current_stock / item.min_stock : item.current_stock;

      restockPriorityItems.push({
        id: item.id,
        sku: item.sku,
        name: item.name,
        category: item.category,
        unit: item.unit,
        current_stock: item.current_stock,
        min_stock: item.min_stock,
        ai_status: status,
        days_of_supply: metrics.daysOfSupply,
        days_of_supply_label: metrics.daysOfSupplyLabel,
        pct_of_min_stock: metrics.pctOfMinStock,
        stock_ratio: stockRatio,
      });
    } else if (status === STOCK_STATUS.NEED_ATTENTION) {
      needAttentionCount += 1;
    }
  }

  restockPriorityItems.sort((a, b) => {
    if (a.stock_ratio !== b.stock_ratio) {
      return a.stock_ratio - b.stock_ratio;
    }
    const daysA = a.days_of_supply ?? Number.POSITIVE_INFINITY;
    const daysB = b.days_of_supply ?? Number.POSITIVE_INFINITY;
    if (daysA !== daysB) {
      return daysA - daysB;
    }
    if (a.current_stock !== b.current_stock) {
      return a.current_stock - b.current_stock;
    }
    return a.name.localeCompare(b.name, 'id');
  });

  const defaultPeriod = resolveDefaultReportPeriod();

  return {
    summary: {
      totalItems: activeItems.length,
      restockPriorityCount,
      needAttentionCount,
      packagingBottleneckCount: computePackagingBottleneckCount(activeItems),
    },
    restockPriorityItems,
    defaultPeriod,
    availableYears: buildAvailableYears(),
    initialStockReport: buildMonthlyStockReport(defaultPeriod.month, defaultPeriod.year),
  };
}

export async function getDashboardStockReport({ month, year }) {
  if (!USE_MOCK) {
    return apiRequest(
      `/dashboard/stock-report?month=${encodeURIComponent(month)}&year=${encodeURIComponent(year)}`,
    );
  }

  await delay(REPORT_DELAY_MS);
  return buildMonthlyStockReport(month, year);
}

