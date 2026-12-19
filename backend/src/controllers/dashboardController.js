import { query } from '../config/db.js';
import { ApiError } from '../utils/errors.js';
import {
  MOVEMENT_TYPES,
  SHORT_MONTH_LABELS,
  STOCK_STATUS,
  computeFallbackStatus,
  getJakartaDateParts,
} from '../utils/status.js';

const DEFAULT_CHART_MAX = 100;
const CHART_SCALE_STEP = 50;
const MIN_FILTER_YEAR = 2020;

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

async function buildMonthlyStockReport(month, year) {
  const numericMonth = Number(month);
  const numericYear = Number(year);

  if (
    !Number.isInteger(numericMonth) ||
    numericMonth < 1 ||
    numericMonth > 12 ||
    !Number.isInteger(numericYear) ||
    numericYear < 2000 ||
    numericYear > 2100
  ) {
    throw new ApiError('Parameter bulan atau tahun tidak valid.', 400);
  }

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

  const { rows } = await query(
    `
    SELECT
      EXTRACT(DAY FROM (created_at AT TIME ZONE 'Asia/Jakarta'))::INTEGER AS day_num,
      movement_type,
      COALESCE(SUM(quantity), 0)::INTEGER AS total_qty
    FROM stock_movements
    WHERE EXTRACT(YEAR FROM (created_at AT TIME ZONE 'Asia/Jakarta'))::INTEGER = $1
      AND EXTRACT(MONTH FROM (created_at AT TIME ZONE 'Asia/Jakarta'))::INTEGER = $2
    GROUP BY day_num, movement_type
    ORDER BY day_num ASC
    `,
    [numericYear, numericMonth],
  );

  for (const row of rows) {
    const bucket = dailyBuckets[row.day_num - 1];
    if (!bucket) continue;
    if (row.movement_type === MOVEMENT_TYPES.STOCK_IN) {
      bucket.stockIn += Number(row.total_qty) || 0;
    } else if (row.movement_type === MOVEMENT_TYPES.STOCK_OUT) {
      bucket.stockOut += Number(row.total_qty) || 0;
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

export async function getDashboardOverview(_req, res) {
  const [featuresRes, bottleneckRes, latestAiRes, periodRes, yearsRes] = await Promise.all([
    query(`
      SELECT
        item_id,
        sku,
        name,
        category,
        unit,
        current_stock,
        min_stock,
        pct_of_min_stock,
        avg_daily_out_30d,
        days_of_supply
      FROM v_item_features_live
      ORDER BY item_id ASC
    `),
    query(`
      SELECT COUNT(*)::INTEGER AS bottleneck_count
      FROM v_packaging_bottleneck
      WHERE is_bottleneck = TRUE
    `),
    query(`
      SELECT DISTINCT ON (item_id)
        item_id,
        predicted_status,
        days_of_supply,
        pct_of_min_stock
      FROM ai_predictions_log
      ORDER BY item_id, created_at DESC, id DESC
    `),
    query(`
      SELECT
        EXTRACT(YEAR FROM (created_at AT TIME ZONE 'Asia/Jakarta'))::INTEGER AS year,
        EXTRACT(MONTH FROM (created_at AT TIME ZONE 'Asia/Jakarta'))::INTEGER AS month
      FROM stock_movements
      ORDER BY created_at DESC, id DESC
      LIMIT 1
    `),
    query(`
      SELECT DISTINCT
        EXTRACT(YEAR FROM (created_at AT TIME ZONE 'Asia/Jakarta'))::INTEGER AS year
      FROM stock_movements
      ORDER BY year DESC
    `),
  ]);

  const latestAiByItemId = new Map(latestAiRes.rows.map((row) => [row.item_id, row]));

  let restockPriorityCount = 0;
  let needAttentionCount = 0;
  const restockPriorityItems = [];

  for (const item of featuresRes.rows) {
    const aiRow = latestAiByItemId.get(item.item_id);
    const status =
      aiRow?.predicted_status || computeFallbackStatus(item.current_stock, item.min_stock);

    if (status === STOCK_STATUS.RESTOCK_PRIORITY) {
      restockPriorityCount += 1;
      const avgDailyOut30d = Number(item.avg_daily_out_30d) || 0;
      const hasSupplyEstimate = item.current_stock === 0 || avgDailyOut30d > 0;
      const daysOfSupply =
        item.current_stock === 0
          ? 0
          : hasSupplyEstimate
            ? Math.max(1, Math.round(Number(item.days_of_supply) || 0))
            : null;
      const stockRatio =
        item.min_stock > 0 ? item.current_stock / item.min_stock : item.current_stock;

      restockPriorityItems.push({
        id: item.item_id,
        sku: item.sku,
        name: item.name,
        category: item.category,
        unit: item.unit,
        current_stock: item.current_stock,
        min_stock: item.min_stock,
        ai_status: status,
        days_of_supply: daysOfSupply,
        days_of_supply_label: daysOfSupply !== null ? `${daysOfSupply} hari` : 'Belum ada data',
        pct_of_min_stock: Math.round(Number(item.pct_of_min_stock) || 0),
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

  const currentJakarta = getJakartaDateParts();
  const defaultPeriod =
    periodRes.rows.length > 0
      ? { month: periodRes.rows[0].month, year: periodRes.rows[0].year }
      : { month: currentJakarta.month, year: currentJakarta.year };

  const yearsSet = new Set();
  for (let y = currentJakarta.year; y >= MIN_FILTER_YEAR; y -= 1) {
    yearsSet.add(y);
  }
  for (const row of yearsRes.rows) {
    if (Number.isInteger(row.year)) {
      yearsSet.add(row.year);
    }
  }
  const availableYears = Array.from(yearsSet).sort((a, b) => b - a);
  const initialStockReport = await buildMonthlyStockReport(defaultPeriod.month, defaultPeriod.year);

  res.json({
    summary: {
      totalItems: featuresRes.rows.length,
      restockPriorityCount,
      needAttentionCount,
      packagingBottleneckCount: bottleneckRes.rows[0]?.bottleneck_count ?? 0,
    },
    restockPriorityItems,
    defaultPeriod,
    availableYears,
    initialStockReport,
  });
}

export async function getDashboardStockReport(req, res) {
  const report = await buildMonthlyStockReport(req.query.month, req.query.year);
  res.json(report);
}
