import { ApiError, apiRequest } from './apiClient';
import { computeItemSupplyMetrics } from './itemService';
import { ITEM_CATEGORIES, MOVEMENT_TYPES, mockStore } from './mockStore';
import { STOCK_STATUS } from '../utils/statusMapper';

const USE_MOCK = import.meta.env.VITE_USE_MOCK !== 'false';
const CHAT_STORAGE_KEY = 'firaza_agent_rara_conversations_v1';
const CHAT_TIMEOUT_MS = 18000;
const MOCK_RESPONSE_DELAY_MS = 650;
const MAX_STORED_CONVERSATIONS = 30;
const MAX_PROMPT_TITLE_LENGTH = 42;
const MAX_ATTACHMENT_TITLE_LENGTH = 45;
const OBJECT_URL_REVOKE_DELAY_MS = 1000;
const MAX_CONTEXT_HISTORY_MESSAGES = 10;
const MAX_SUMMARY_ITEMS = 4;
const MAX_BOTTLENECK_PREVIEW_ITEMS = 3;
const RECENT_STOCK_OUT_LIMIT = 5;
const DEFAULT_MIN_ORDER_QTY = 10;

export const ALLOWED_ATTACHMENT_EXTENSIONS = [
  '.csv',
  '.xlsx',
  '.xls',
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.txt',
];
const BYTES_PER_MB = 1024 * 1024;
export const MAX_ATTACHMENT_SIZE_BYTES = 5 * BYTES_PER_MB;
export const MAX_ATTACHMENT_COUNT = 3;
export const MAX_TOTAL_ATTACHMENT_SIZE_BYTES = 10 * BYTES_PER_MB;

export const CHAT_FALLBACK_MESSAGE =
  'Maaf, layanan Agent Rara sedang sibuk atau melewati batas waktu (18 detik). Silakan periksa ringkasan stok di Dashboard atau coba kirim ulang pertanyaan Anda.';

const INITIAL_CONVERSATIONS = [
  {
    id: 'conv-ramai',
    title: 'Ringkasan Stock Pada Bulan Ramai',
    updatedAt: '2026-12-18T09:00:00.000Z',
    messages: [
      {
        id: 'msg-ramai-1',
        role: 'user',
        text: 'Tolong buatkan ringkasan stok untuk persiapan bulan ramai.',
        createdAt: '2026-12-18T09:00:00.000Z',
      },
      {
        id: 'msg-ramai-2',
        role: 'assistant',
        text: 'Berdasarkan data gudang saat ini, beberapa item fast-moving perlu dipantau menjelang bulan ramai. Anda dapat menanyakan daftar item Restock Priority, Need Attention, atau kapasitas kemasan kapan saja.',
        createdAt: '2026-12-18T09:00:05.000Z',
        feedback: null,
      },
    ],
  },
  {
    id: 'conv-restock',
    title: 'Prioritas Restock',
    updatedAt: '2026-12-17T14:30:00.000Z',
    messages: [
      {
        id: 'msg-restock-1',
        role: 'user',
        text: 'Barang apa saja yang masuk prioritas restock?',
        createdAt: '2026-12-17T14:30:00.000Z',
      },
      {
        id: 'msg-restock-2',
        role: 'assistant',
        text: 'Saya telah merangkum item dengan stok di bawah batas minimum atau days of supply kritis. Ketik "cek prioritas restock" untuk melihat daftar terbaru dari inventori.',
        createdAt: '2026-12-17T14:30:04.000Z',
        feedback: null,
      },
    ],
  },
  {
    id: 'conv-anomali',
    title: 'Rekap Barang Anomali Keluar',
    updatedAt: '2026-12-16T11:15:00.000Z',
    messages: [
      {
        id: 'msg-anomali-1',
        role: 'user',
        text: 'Ada rekap barang dengan lonjakan stock-out?',
        createdAt: '2026-12-16T11:15:00.000Z',
      },
      {
        id: 'msg-anomali-2',
        role: 'assistant',
        text: 'Lonjakan pengeluaran barang biasanya terlihat pada transaksi Stock-Out dengan kuantitas jauh di atas rata-rata harian 30 hari. Tanyakan "rekap stock-out" untuk melihat ringkasannya.',
        createdAt: '2026-12-16T11:15:05.000Z',
        feedback: null,
      },
    ],
  },
];

function cloneDefaultConversations() {
  return INITIAL_CONVERSATIONS.map((conv) => ({
    ...conv,
    messages: conv.messages.map((msg) => ({ ...msg })),
  }));
}

export function loadConversations() {
  try {
    const raw = window.localStorage.getItem(CHAT_STORAGE_KEY);
    if (!raw) {
      const defaults = cloneDefaultConversations();
      saveConversations(defaults);
      return defaults;
    }

    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      const defaults = cloneDefaultConversations();
      saveConversations(defaults);
      return defaults;
    }

    return parsed;
  } catch {
    return cloneDefaultConversations();
  }
}

export function saveConversations(conversations) {
  try {
    const trimmed = Array.isArray(conversations)
      ? conversations.slice(0, MAX_STORED_CONVERSATIONS)
      : [];
    window.localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Abaikan jika localStorage penuh atau diblokir browser
  }
}

export function createNewConversation(title = 'Obrolan Baru') {
  return {
    id: `conv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title,
    updatedAt: new Date().toISOString(),
    messages: [],
  };
}

export function deriveConversationTitle(promptText, attachmentName = '') {
  const cleaned = String(promptText ?? '').trim();
  if (cleaned) {
    return cleaned.length > MAX_PROMPT_TITLE_LENGTH
      ? `${cleaned.slice(0, MAX_PROMPT_TITLE_LENGTH)}...`
      : cleaned;
  }
  if (attachmentName) {
    return `Lampiran: ${attachmentName}`.slice(0, MAX_ATTACHMENT_TITLE_LENGTH);
  }
  return 'Obrolan Baru';
}

export function validateAttachmentFile(file) {
  if (!file) {
    return { valid: false, error: 'File tidak ditemukan.' };
  }

  const fileName = String(file.name ?? '').toLowerCase();
  const hasValidExt = ALLOWED_ATTACHMENT_EXTENSIONS.some((ext) => fileName.endsWith(ext));

  if (!hasValidExt) {
    return {
      valid: false,
      error: `Format file tidak didukung. Gunakan: ${ALLOWED_ATTACHMENT_EXTENSIONS.join(', ')}`,
    };
  }

  if (file.size > MAX_ATTACHMENT_SIZE_BYTES) {
    return {
      valid: false,
      error: 'Ukuran file melebihi batas maksimal 5 MB.',
    };
  }

  return { valid: true, error: null };
}

// Validasi gabungan agar batas jumlah & total ukuran tetap terjaga saat file ditambah bertahap
export function validateAttachmentBatch(existingAttachments = [], newFiles = []) {
  const accepted = [];
  const errors = [];
  let totalSize = existingAttachments.reduce((sum, item) => sum + (item.size || 0), 0);
  let slotsLeft = MAX_ATTACHMENT_COUNT - existingAttachments.length;

  for (const file of newFiles) {
    if (slotsLeft <= 0) {
      errors.push(`Maksimal ${MAX_ATTACHMENT_COUNT} file per pesan.`);
      break;
    }

    const validation = validateAttachmentFile(file);
    if (!validation.valid) {
      errors.push(`${file.name}: ${validation.error}`);
      continue;
    }

    if (totalSize + file.size > MAX_TOTAL_ATTACHMENT_SIZE_BYTES) {
      errors.push('Total ukuran lampiran melebihi batas maksimal 10 MB.');
      continue;
    }

    accepted.push(file);
    totalSize += file.size;
    slotsLeft -= 1;
  }

  return { accepted, errors };
}

// Mendukung data lama di localStorage yang masih memakai field tunggal `attachment`
export function getMessageAttachments(message) {
  if (Array.isArray(message?.attachments)) return message.attachments;
  return message?.attachment ? [message.attachment] : [];
}

export function toAttachmentMeta(attachments = []) {
  return attachments.map((item) => ({
    name: item.name,
    size: item.size,
    type: item.type,
  }));
}

const attachmentBlobRegistry = new Map();

function getAttachmentKey(fileMeta) {
  return `${fileMeta?.name ?? ''}::${fileMeta?.size ?? 0}::${fileMeta?.type ?? ''}`;
}

export function registerAttachmentFile(file) {
  if (!file) return;
  attachmentBlobRegistry.set(getAttachmentKey(file), file);
}

export function downloadAttachment(fileMeta) {
  const blob = attachmentBlobRegistry.get(getAttachmentKey(fileMeta));
  if (!blob) return false;

  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = fileMeta.name || 'lampiran';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), OBJECT_URL_REVOKE_DELAY_MS);
  return true;
}

export function getAttachmentBadgeStyle(fileName = '') {
  const lowerName = String(fileName).toLowerCase();

  if (lowerName.endsWith('.pdf')) {
    return {
      containerClass: 'bg-red-50',
      iconClass: 'text-red-600',
      kind: 'pdf',
    };
  }

  if (lowerName.endsWith('.txt')) {
    return {
      containerClass: 'bg-slate-100',
      iconClass: 'text-slate-600',
      kind: 'txt',
    };
  }

  if (
    lowerName.endsWith('.png') ||
    lowerName.endsWith('.jpg') ||
    lowerName.endsWith('.jpeg') ||
    lowerName.endsWith('.webp')
  ) {
    return {
      containerClass: 'bg-sky-50',
      iconClass: 'text-sky-600',
      kind: 'image',
    };
  }

  return {
    containerClass: 'bg-[#E8F5EF]',
    iconClass: 'text-[#157A62]',
    kind: 'spreadsheet',
  };
}

function buildMockWarehouseReply(promptText, attachments = []) {
  const query = String(promptText ?? '').toLowerCase();
  const activeItems = mockStore.items.filter((item) => item.is_active);

  const enriched = activeItems.map((item) => {
    const metrics = computeItemSupplyMetrics(item);
    return { ...item, ...metrics };
  });

  const restockItems = enriched.filter((item) => item.status === STOCK_STATUS.RESTOCK_PRIORITY);
  const attentionItems = enriched.filter((item) => item.status === STOCK_STATUS.NEED_ATTENTION);
  const finishedGoods = enriched.filter(
    (item) => item.category === ITEM_CATEGORIES.FINISHED_GOODS,
  );

  const activeById = new Map(activeItems.map((item) => [item.id, item]));
  const bottleneckItems = finishedGoods.filter((item) => {
    if (item.current_stock <= 0) return false;
    const mappings = mockStore.packagingMap.filter((m) => m.finished_item_id === item.id);
    if (mappings.length === 0) return false;
    const maxPackable = mappings.reduce((minVal, mapping) => {
      const pkg = activeById.get(mapping.packaging_item_id);
      if (!pkg) return minVal;
      return Math.min(minVal, Math.floor(pkg.current_stock / mapping.qty_per_unit));
    }, Number.POSITIVE_INFINITY);
    return maxPackable < item.current_stock;
  });

  const attachmentNote = attachments.length > 0
    ? `${attachments.length} lampiran (${attachments
        .map((item) => `"${item.name}"`)
        .join(', ')}) telah diterima. `
    : '';

  if (query.includes('draft') || query.includes('pemasok') || query.includes('pesanan') || query.includes('supplier')) {
    const urgentItems = restockItems.length > 0 ? restockItems : attentionItems;
    if (urgentItems.length === 0) {
      return `${attachmentNote}Saat ini seluruh stok masih berada di batas aman sehingga belum ada item mendesak untuk dibuatkan draft pesanan pemasok.`;
    }
    const targetSupplier = urgentItems[0].supplier || 'Mitra Pemasok';
    const supplierItems = urgentItems
      .filter((item) => (item.supplier || 'Mitra Pemasok') === targetSupplier)
      .slice(0, MAX_SUMMARY_ITEMS);
    const orderLines = supplierItems
      .map((item) => {
        const orderQty = Math.max(
          item.min_stock * 2 - item.current_stock,
          item.min_stock || DEFAULT_MIN_ORDER_QTY,
        );
        return `- ${item.name} (${item.sku}): ${orderQty} ${item.unit}`;
      })
      .join('\n');

    return `${attachmentNote}Berikut draft pesan pemesanan untuk ${targetSupplier}:\n\nHalo Tim ${targetSupplier},\nKami dari Gudang Firaza ingin melakukan pemesanan restock untuk item berikut:\n${orderLines}\n\nMohon konfirmasi ketersediaan stok dan estimasi pengiriman. Terima kasih.`;
  }

  if (query.includes('restock') || query.includes('prioritas') || query.includes('habis') || query.includes('menipis')) {
    if (restockItems.length === 0) {
      return `${attachmentNote}Saat ini tidak ada item berstatus Restock Priority. Semua stok berada di atas batas kritis (${activeItems.length} item aktif dipantau).`;
    }
    const topNames = restockItems
      .slice(0, MAX_SUMMARY_ITEMS)
      .map((item) => `${item.name} (${item.sku}: sisa ${item.current_stock} ${item.unit}, min ${item.min_stock})`)
      .join('; ');
    return `${attachmentNote}Terdapat ${restockItems.length} item berstatus Restock Priority yang perlu segera dipesan: ${topNames}.`;
  }

  if (query.includes('attention') || query.includes('perhatian') || query.includes('menipis')) {
    const topAttention = attentionItems
      .slice(0, MAX_SUMMARY_ITEMS)
      .map((item) => `${item.name} (${item.current_stock} ${item.unit})`)
      .join(', ');
    return `${attachmentNote}Ada ${attentionItems.length} item berstatus Need Attention${
      topAttention ? `: ${topAttention}` : ''
    }. Disarankan menjadwalkan pembelian dalam beberapa hari ke depan.`;
  }

  if (query.includes('kemasan') || query.includes('bottleneck') || query.includes('paket')) {
    if (bottleneckItems.length === 0) {
      return `${attachmentNote}Kapasitas bahan kemasan saat ini mencukupi untuk seluruh stok barang jadi yang tersedia.`;
    }
    const names = bottleneckItems
      .slice(0, MAX_BOTTLENECK_PREVIEW_ITEMS)
      .map((item) => `${item.name} (${item.sku})`)
      .join(', ');
    return `${attachmentNote}Ditemukan ${bottleneckItems.length} produk jadi yang mengalami bottleneck kemasan: ${names}. Periksa stok bahan kemasan terkait di halaman Inventory.`;
  }

  if (query.includes('anomali') || query.includes('keluar') || query.includes('stock-out') || query.includes('ramai')) {
    const recentOut = mockStore.movements
      .filter((m) => m.movement_type === MOVEMENT_TYPES.STOCK_OUT)
      .slice(0, RECENT_STOCK_OUT_LIMIT);
    const totalOutQty = recentOut.reduce((sum, m) => sum + Number(m.quantity || 0), 0);
    return `${attachmentNote}Dari ${recentOut.length} transaksi Stock-Out terbaru tercatat total ${totalOutQty} unit keluar. Pantau grafik Laporan Stok di Dashboard untuk melihat perbandingan Stock-In vs Stock-Out per periode.`;
  }

  if (attachments.length > 0 && !query) {
    return `${attachmentNote}Saya sudah mencatat file tersebut. Tanyakan hal spesifik mengenai data barang atau mutasi yang ingin Anda analisis.`;
  }

  return `${attachmentNote}Ringkasan gudang saat ini: ${activeItems.length} item aktif dipantau — ${restockItems.length} Restock Priority, ${attentionItems.length} Need Attention, dan ${bottleneckItems.length} bottleneck kemasan. Anda bisa menanyakan detail item tertentu, prioritas restock, atau rekap stock-out.`;
}

function withTimeout(promise, timeoutMs = CHAT_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new ApiError('Permintaan ke Agent Rara melebihi batas waktu.', 408));
    }, timeoutMs);

    promise
      .then((result) => {
        window.clearTimeout(timer);
        resolve(result);
      })
      .catch((error) => {
        window.clearTimeout(timer);
        reject(error);
      });
  });
}

export async function sendChatPrompt({ conversationId, message, attachments = [], history = [] }) {
  const cleanMessage = String(message ?? '').trim();
  if (!cleanMessage && attachments.length === 0) {
    throw new Error('Pesan atau lampiran tidak boleh kosong.');
  }

  if (USE_MOCK) {
    const mockTask = new Promise((resolve) => {
      window.setTimeout(() => {
        resolve({
          conversationId,
          reply: buildMockWarehouseReply(cleanMessage, attachments),
          source: 'mock',
        });
      }, MOCK_RESPONSE_DELAY_MS);
    });

    return withTimeout(mockTask, CHAT_TIMEOUT_MS);
  }

  const formPayload = {
    conversation_id: conversationId,
    message: cleanMessage,
    history: history.slice(-MAX_CONTEXT_HISTORY_MESSAGES).map((item) => ({
      role: item.role,
      text: item.text,
    })),
    attachments: toAttachmentMeta(attachments),
  };

  try {
    const response = await apiRequest('/ai/chat', {
      method: 'POST',
      timeoutMs: CHAT_TIMEOUT_MS,
      body: JSON.stringify(formPayload),
    });

    return {
      conversationId: response?.conversation_id ?? conversationId,
      reply: response?.reply || response?.message || CHAT_FALLBACK_MESSAGE,
      source: response?.source ?? 'ai',
    };
  } catch (error) {
    const safeErrorMessage =
      error instanceof ApiError ? error.message : CHAT_FALLBACK_MESSAGE;
    return {
      conversationId,
      reply: CHAT_FALLBACK_MESSAGE,
      source: 'fallback',
      errorMessage: safeErrorMessage,
    };
  }
}

