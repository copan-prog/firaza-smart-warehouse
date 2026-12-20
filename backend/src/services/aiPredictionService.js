import crypto from 'node:crypto';
import { query, withTransaction } from '../config/db.js';
import { env } from '../config/env.js';
import { ApiError } from '../utils/errors.js';

const DEFAULT_HEALTH_TIMEOUT_MS = 3000;
const DEFAULT_PREDICT_TIMEOUT_MS = 8000;
const AUTO_REFRESH_TIMEOUT_MS = 4000;

function normalizeBaseUrl(rawUrl) {
  return String(rawUrl ?? '').trim().replace(/\/+$/, '');
}

export function getAiServiceBaseUrl() {
  return normalizeBaseUrl(env.aiServiceUrl);
}

export function isAiServiceConfigured() {
  return Boolean(getAiServiceBaseUrl());
}

export async function checkAiServiceHealth({ timeoutMs = DEFAULT_HEALTH_TIMEOUT_MS } = {}) {
  const baseUrl = getAiServiceBaseUrl();
  if (!baseUrl) {
    return { status: 'unconfigured' };
  }

  try {
    const response = await fetch(`${baseUrl}/health`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!response.ok) {
      return {
        status: 'degraded',
        url: baseUrl,
        httpStatus: response.status,
      };
    }

    const data = await response.json();
    return {
      status: data?.model_loaded ? 'connected' : 'degraded',
      url: baseUrl,
      modelName: data?.model_name ?? null,
      horizonDays: data?.horizon_days ?? null,
      featureCount: data?.feature_count ?? null,
    };
  } catch (error) {
    return {
      status: 'unreachable',
      url: baseUrl,
      error: error?.message || 'Gagal menghubungi AI Service.',
    };
  }
}

function normalizeItemIds(itemIds) {
  if (!Array.isArray(itemIds) || itemIds.length === 0) {
    return null;
  }
  const unique = Array.from(
    new Set(
      itemIds
        .map((id) => Number(id))
        .filter((id) => Number.isInteger(id) && id > 0),
    ),
  );
  return unique.length > 0 ? unique : null;
}

async function fetchLiveFeatures(itemIds = null) {
  const normalizedIds = normalizeItemIds(itemIds);
  if (normalizedIds) {
    const { rows } = await query(
      `
      SELECT
        item_id,
        sku,
        name,
        category,
        unit,
        current_stock,
        min_stock,
        pct_of_min_stock,
        avg_daily_out_7d,
        avg_daily_out_30d,
        days_of_supply,
        is_packaging
      FROM v_item_features_live
      WHERE item_id = ANY($1::INT[])
      ORDER BY item_id ASC
      `,
      [normalizedIds],
    );
    return rows;
  }

  const { rows } = await query(
    `
    SELECT
      item_id,
      sku,
      name,
      category,
      unit,
      current_stock,
      min_stock,
      pct_of_min_stock,
      avg_daily_out_7d,
      avg_daily_out_30d,
      days_of_supply,
      is_packaging
    FROM v_item_features_live
    ORDER BY item_id ASC
    `,
  );
  return rows;
}

async function requestPredictionsFromAiService(
  features,
  { referenceDate = null, timeoutMs = DEFAULT_PREDICT_TIMEOUT_MS } = {},
) {
  const baseUrl = getAiServiceBaseUrl();
  if (!baseUrl) {
    throw new ApiError(
      'AI_SERVICE_URL belum diatur. Isi AI_SERVICE_URL di backend/.env (misal http://localhost:8000).',
      503,
    );
  }

  const payload = {
    items: features.map((row) => ({
      item_id: Number(row.item_id),
      sku: String(row.sku),
      name: row.name ? String(row.name) : null,
      category: row.category ? String(row.category) : null,
      unit: row.unit ? String(row.unit) : 'pcs',
      current_stock: Math.max(0, Number(row.current_stock) || 0),
      min_stock: Math.max(0, Number(row.min_stock) || 0),
      pct_of_min_stock: Math.max(0, Number(row.pct_of_min_stock) || 0),
      avg_daily_out_7d: Math.max(0, Number(row.avg_daily_out_7d) || 0),
      avg_daily_out_30d: Math.max(0, Number(row.avg_daily_out_30d) || 0),
      days_of_supply: Math.max(0, Number(row.days_of_supply) || 0),
      is_packaging: Number(row.is_packaging) === 1 ? 1 : 0,
    })),
    ...(referenceDate ? { reference_date: String(referenceDate) } : {}),
  };

  let response;
  try {
    response = await fetch(`${baseUrl}/predict`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw new ApiError(
      `Gagal menghubungi Firaza AI Service di ${baseUrl}: ${error?.message || 'timeout/network error'}`,
      503,
    );
  }

  const rawText = await response.text();
  let parsed = null;
  try {
    parsed = rawText ? JSON.parse(rawText) : null;
  } catch {
    parsed = null;
  }

  if (!response.ok) {
    const detail = parsed?.detail ? JSON.stringify(parsed.detail) : rawText || response.statusText;
    throw new ApiError(`AI Service mengembalikan HTTP ${response.status}: ${detail}`, 502);
  }

  if (!parsed || !Array.isArray(parsed.predictions)) {
    throw new ApiError('Format respons AI Service tidak valid (predictions tidak ditemukan).', 502);
  }

  return parsed;
}

export async function refreshAiPredictions({
  itemIds = null,
  referenceDate = null,
  timeoutMs = DEFAULT_PREDICT_TIMEOUT_MS,
} = {}) {
  const features = await fetchLiveFeatures(itemIds);
  if (features.length === 0) {
    return {
      modelName: null,
      horizonDays: null,
      referenceDate: referenceDate ?? null,
      batchId: null,
      updatedCount: 0,
      summary: {
        restock_priority_count: 0,
        need_attention_count: 0,
        safe_count: 0,
      },
      predictions: [],
    };
  }

  const aiResponse = await requestPredictionsFromAiService(features, {
    referenceDate,
    timeoutMs,
  });

  const itemIdBySku = new Map(features.map((row) => [String(row.sku), Number(row.item_id)]));
  const batchId = `xgb_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;

  const savedRows = await withTransaction(async (client) => {
    const inserted = [];
    for (const pred of aiResponse.predictions) {
      const resolvedItemId =
        Number.isInteger(Number(pred.item_id)) && Number(pred.item_id) > 0
          ? Number(pred.item_id)
          : itemIdBySku.get(String(pred.sku));

      if (!resolvedItemId) {
        continue;
      }

      const avg7 = Math.max(0, Number(pred.avg_daily_out_7d) || 0);
      const avg30 = Math.max(0, Number(pred.avg_daily_out_30d) || 0);
      const dos = Math.max(0, Number(pred.days_of_supply) || 0);
      const pctMin = Math.max(0, Number(pred.pct_of_min_stock) || 0);
      const confidence =
        pred.confidence === null || pred.confidence === undefined
          ? null
          : Math.min(1, Math.max(0, Number(pred.confidence)));
      const modelName = String(pred.model_name || aiResponse.model_name || 'XGBClassifier_H3').trim();
      const reasonText = String(pred.reason_text || '').trim();
      const recommendationText = String(pred.recommendation_text || '').trim();
      const summarySource = String(pred.summary_source || 'fallback_rule_sql').trim();

      const { rows } = await client.query(
        `
        INSERT INTO ai_predictions_log (
          item_id,
          predicted_status,
          avg_daily_out_7d,
          avg_daily_out_30d,
          days_of_supply,
          pct_of_min_stock,
          model_name,
          confidence,
          reason_text,
          recommendation_text,
          ai_summary,
          summary_source,
          analysis_batch_id
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, '', $11, $12)
        RETURNING
          id,
          item_id,
          predicted_status,
          confidence,
          model_name,
          summary_source,
          analysis_batch_id,
          created_at
        `,
        [
          resolvedItemId,
          pred.predicted_status,
          avg7,
          avg30,
          dos,
          pctMin,
          modelName,
          confidence,
          reasonText,
          recommendationText,
          summarySource,
          batchId,
        ],
      );

      inserted.push({
        ...rows[0],
        sku: pred.sku,
        name: pred.name ?? null,
        confidence_level: pred.confidence_level ?? null,
        reason_text: reasonText,
        recommendation_text: recommendationText,
      });
    }
    return inserted;
  });

  return {
    modelName: aiResponse.model_name ?? 'XGBClassifier_H3',
    horizonDays: aiResponse.horizon_days ?? 3,
    referenceDate: aiResponse.reference_date ?? null,
    generatedAtWib: aiResponse.generated_at_wib ?? null,
    batchId,
    updatedCount: savedRows.length,
    summary: aiResponse.summary ?? {
      restock_priority_count: savedRows.filter((r) => r.predicted_status === 'Restock Priority').length,
      need_attention_count: savedRows.filter((r) => r.predicted_status === 'Need Attention').length,
      safe_count: savedRows.filter((r) => r.predicted_status === 'Safe').length,
    },
    predictions: savedRows,
  };
}

/**
 * Best-effort auto-refresh setelah mutasi stok/item.
 * Tidak pernah menggagalkan transaksi utama jika AI Service belum dijalankan.
 */
export async function safeRefreshAiPredictions({ itemIds = null, context = 'mutation' } = {}) {
  if (!isAiServiceConfigured()) {
    return { ok: false, skipped: true, reason: 'AI_SERVICE_URL belum diatur' };
  }

  try {
    const result = await refreshAiPredictions({
      itemIds,
      timeoutMs: AUTO_REFRESH_TIMEOUT_MS,
    });
    return { ok: true, skipped: false, ...result };
  } catch (error) {
    console.warn(`[ai-service] Auto-refresh gagal (${context}): ${error.message}`);
    return { ok: false, skipped: false, error: error.message };
  }
}
