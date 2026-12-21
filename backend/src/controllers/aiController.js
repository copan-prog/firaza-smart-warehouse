import { query } from '../config/db.js';
import { env, isGeminiConfigured } from '../config/env.js';
import { generateChatReply } from '../services/aiChatService.js';
import {
  checkAiServiceHealth,
  refreshAiPredictions,
} from '../services/aiPredictionService.js';
import { ApiError } from '../utils/errors.js';

export async function getAiStatus(_req, res) {
  const [aiHealth, logStatsRes, latestRowRes] = await Promise.all([
    checkAiServiceHealth(),
    query(`
      SELECT
        COUNT(*)::INTEGER AS total_logs,
        COUNT(DISTINCT item_id)::INTEGER AS covered_items
      FROM ai_predictions_log
    `),
    query(`
      SELECT
        id,
        item_id,
        predicted_status,
        model_name,
        confidence,
        summary_source,
        analysis_batch_id,
        created_at
      FROM ai_predictions_log
      ORDER BY created_at DESC, id DESC
      LIMIT 1
    `),
  ]);

  const stats = logStatsRes.rows[0] ?? { total_logs: 0, covered_items: 0 };
  const latest = latestRowRes.rows[0] ?? null;

  res.json({
    aiService: aiHealth,
    geminiChat: {
      configured: isGeminiConfigured(),
      model: env.gemini.model,
    },
    predictionsLog: {
      totalLogs: stats.total_logs,
      coveredItems: stats.covered_items,
      latestPrediction: latest,
    },
  });
}

export async function postRefreshAiPredictions(req, res) {
  const payload = req.body ?? {};
  const rawItemIds = payload.item_ids ?? payload.itemIds ?? null;
  const referenceDate = payload.reference_date ?? payload.referenceDate ?? null;

  if (rawItemIds !== null && !Array.isArray(rawItemIds)) {
    throw new ApiError('Parameter item_ids harus berupa array angka ID item.', 400);
  }

  if (referenceDate !== null && !/^\d{4}-\d{2}-\d{2}$/.test(String(referenceDate))) {
    throw new ApiError('Parameter reference_date harus berformat YYYY-MM-DD.', 400);
  }

  const result = await refreshAiPredictions({
    itemIds: rawItemIds,
    referenceDate,
  });

  res.json({
    message: `Berhasil memperbarui ${result.updatedCount} prediksi risiko stok menggunakan ${result.modelName ?? 'AI Service'}.`,
    ...result,
  });
}

export async function postAiChat(req, res) {
  const payload = req.body ?? {};
  const conversationId = payload.conversation_id ?? payload.conversationId ?? null;
  const message = String(payload.message ?? '').trim();
  const attachments = Array.isArray(payload.attachments) ? payload.attachments : [];
  const history = Array.isArray(payload.history) ? payload.history : [];

  if (!message && attachments.length === 0) {
    throw new ApiError('Pesan atau lampiran tidak boleh kosong.', 400);
  }

  const result = await generateChatReply({ message, attachments, history });
  res.json({
    conversation_id: conversationId,
    reply: result.reply,
    source: result.source,
    ...(result.model ? { model: result.model } : {}),
  });
}
