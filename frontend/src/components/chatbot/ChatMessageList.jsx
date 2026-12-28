import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Pencil, ThumbsDown, ThumbsUp } from 'lucide-react';
import { useToast } from '../../hooks/useToast';
import { downloadAttachment, getAttachmentBadgeStyle, getMessageAttachments } from '../../services/aiService';
import { getAttachmentIcon } from './attachmentUi';
import ChatMarkdown from './ChatMarkdown';

const COMPACT_EDIT_MAX_HEIGHT_PX = 96;
const FULL_EDIT_MAX_HEIGHT_PX = 140;
const COPY_FEEDBACK_DURATION_MS = 1800;

export default function ChatMessageList({
  messages,
  isSending,
  onEditPrompt,
  onFeedback,
  compact = false,
  innerClassName = '',
}) {
  const bottomRef = useRef(null);
  const { showToast } = useToast();
  const [editingId, setEditingId] = useState(null);
  const [editingText, setEditingText] = useState('');
  const [copiedId, setCopiedId] = useState(null);
  const copyTimerRef = useRef(null);
  const editTextareaRef = useRef(null);

  useEffect(() => {
    const el = editTextareaRef.current;
    if (!el || !editingId) return;
    el.style.height = 'auto';
    const maxHeight = compact ? COMPACT_EDIT_MAX_HEIGHT_PX : FULL_EDIT_MAX_HEIGHT_PX;
    el.style.height = `${Math.min(el.scrollHeight, maxHeight)}px`;
  }, [editingText, editingId, compact]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isSending]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopy = async (messageId, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(messageId);
      if (copyTimerRef.current) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedId(null);
      }, COPY_FEEDBACK_DURATION_MS);
    } catch {
      showToast('Gagal menyalin teks ke clipboard.', 'error');
    }
  };

  const handleStartEdit = (msg) => {
    setEditingId(msg.id);
    setEditingText(msg.text || '');
  };

  const handleCancelEdit = () => {
    setEditingId(null);
    setEditingText('');
  };

  const handleSaveEdit = async (messageId, originalText) => {
    const trimmed = editingText.trim();
    if (!trimmed || trimmed === (originalText ?? '').trim() || isSending || !onEditPrompt) {
      return;
    }
    setEditingId(null);
    setEditingText('');
    await onEditPrompt(messageId, trimmed);
  };

  const handleDownloadFile = (fileMeta) => {
    const ok = downloadAttachment(fileMeta);
    if (!ok) {
      showToast('File dari sesi sebelumnya tidak tersimpan di browser untuk diunduh.', 'info');
    }
  };

  if (messages.length === 0 && !isSending) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center px-4 text-center">
        <p className={`${compact ? 'text-xs' : 'text-sm'} font-medium text-[#162b23]`}>
          Mulai obrolan baru dengan Agent Rara
        </p>
        <p className={`mt-1 ${compact ? 'text-[11px]' : 'text-xs'} text-[#51645a]`}>
          Tanyakan stok barang, prioritas restock, atau lampirkan file laporan gudang.
        </p>
      </div>
    );
  }

  const textSizeClass = compact
    ? 'text-[12.5px] leading-[18px]'
    : 'text-[14px] leading-[20px]';
  const iconSizeClass = compact ? 'h-3 w-3' : 'h-3.5 w-3.5';

  return (
    <div
      className={`scrollbar-thin flex-1 overflow-y-auto ${
        compact ? 'px-3.5 pt-5 pb-3' : 'px-4 pt-6 pb-4'
      }`}
    >
      <div className={`${compact ? 'space-y-4' : 'space-y-5'} ${innerClassName}`}>
      {messages.map((msg) => {
        if (msg.role === 'user') {
          const isEditing = editingId === msg.id;
          const isEditUnchanged = editingText.trim() === (msg.text ?? '').trim();

          return (
            <div key={msg.id} className="flex flex-col items-end gap-1">
              {isEditing ? (
                <div
                  className={`rounded-[16px] border border-[#157A62] bg-white shadow-xs ${
                    compact ? 'w-full p-2.5' : 'w-full max-w-[84%] p-3'
                  }`}
                >
                  <textarea
                    ref={editTextareaRef}
                    rows={1}
                    value={editingText}
                    onChange={(event) => setEditingText(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && !event.shiftKey) {
                        event.preventDefault();
                        handleSaveEdit(msg.id, msg.text);
                      } else if (event.key === 'Escape') {
                        handleCancelEdit();
                      }
                    }}
                    className={`scrollbar-thin w-full resize-none bg-transparent text-[#162b23] focus:outline-none ${textSizeClass}`}
                    autoFocus
                  />
                  <div className="mt-2 flex items-center justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={handleCancelEdit}
                      className="cursor-pointer rounded-md border border-[#e2e9e6] bg-white px-2.5 py-1 text-[11px] font-medium text-[#51645a] transition-colors hover:bg-[#f0f4f2]"
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      disabled={!editingText.trim() || isEditUnchanged || isSending}
                      onClick={() => handleSaveEdit(msg.id, msg.text)}
                      className="cursor-pointer rounded-md bg-[#157A62] px-2.5 py-1 text-[11px] font-medium text-white transition-colors hover:bg-[#116450] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Kirim
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div
                    className={`max-w-[84%] bg-[#e8ecea] text-[#162b23] ${
                      compact
                        ? 'rounded-[16px] px-3 py-2'
                        : 'rounded-[20px] px-4 py-3'
                    } ${textSizeClass}`}
                  >
                    {getMessageAttachments(msg).map((file, fileIdx) => {
                      const badgeStyle = getAttachmentBadgeStyle(file.name);
                      const IconComponent = getAttachmentIcon(badgeStyle.kind);

                      return (
                        <button
                          key={`${msg.id}-file-${fileIdx}`}
                          type="button"
                          onClick={() => handleDownloadFile(file)}
                          title="Klik untuk mengunduh file"
                          className="mb-1.5 flex w-full cursor-pointer items-center gap-1.5 rounded-lg bg-white/85 px-2 py-1 text-left text-[11px] font-medium text-[#162b23] transition-colors hover:bg-white"
                        >
                          <IconComponent className={`h-3 w-3 shrink-0 ${badgeStyle.iconClass}`} />
                          <span className="truncate hover:underline">{file.name}</span>
                        </button>
                      );
                    })}
                    {msg.text && <p className="whitespace-pre-wrap break-words">{msg.text}</p>}
                  </div>

                  <div className="flex items-center gap-1 pr-1 text-[#51645a]">
                    {msg.text && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleCopy(msg.id, msg.text)}
                          aria-label={copiedId === msg.id ? 'Tersalin' : 'Salin pertanyaan'}
                          title={copiedId === msg.id ? 'Tersalin' : 'Salin'}
                          className={`inline-flex cursor-pointer items-center gap-1 rounded p-1 transition-colors hover:bg-[#e2e9e6] ${
                            copiedId === msg.id ? 'text-[#157A62]' : 'hover:text-[#162b23]'
                          }`}
                        >
                          {copiedId === msg.id ? (
                            <>
                              <Check className={iconSizeClass} />
                              <span className="text-[11px] font-medium">Tersalin</span>
                            </>
                          ) : (
                            <Copy className={iconSizeClass} />
                          )}
                        </button>
                        {onEditPrompt && !isSending && (
                          <button
                            type="button"
                            onClick={() => handleStartEdit(msg)}
                            aria-label="Edit pesan"
                            title="Edit pesan"
                            className="cursor-pointer rounded p-1 transition-colors hover:bg-[#e2e9e6] hover:text-[#162b23]"
                          >
                            <Pencil className={iconSizeClass} />
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </>
              )}
            </div>
          );
        }

        return (
          <div key={msg.id} className="flex flex-col items-start gap-1.5 pr-1">
            <ChatMarkdown
              content={msg.text}
              compact={compact}
              className={textSizeClass}
            />
            <div className="flex items-center gap-1.5 text-[#51645a]">
              <button
                type="button"
                onClick={() => onFeedback?.(msg.id, 'up')}
                aria-label="Respons membantu"
                title="Membantu"
                className={`cursor-pointer rounded p-1 transition-colors hover:bg-[#e2e9e6] ${
                  msg.feedback === 'up' ? 'text-[#157A62]' : 'hover:text-[#162b23]'
                }`}
              >
                <ThumbsUp className={iconSizeClass} />
              </button>
              <button
                type="button"
                onClick={() => onFeedback?.(msg.id, 'down')}
                aria-label="Respons kurang tepat"
                title="Kurang tepat"
                className={`cursor-pointer rounded p-1 transition-colors hover:bg-[#e2e9e6] ${
                  msg.feedback === 'down' ? 'text-red-600' : 'hover:text-[#162b23]'
                }`}
              >
                <ThumbsDown className={iconSizeClass} />
              </button>
              <button
                type="button"
                onClick={() => handleCopy(msg.id, msg.text)}
                aria-label={copiedId === msg.id ? 'Tersalin' : 'Salin jawaban'}
                title={copiedId === msg.id ? 'Tersalin' : 'Salin'}
                className={`inline-flex cursor-pointer items-center gap-1 rounded p-1 transition-colors hover:bg-[#e2e9e6] ${
                  copiedId === msg.id ? 'text-[#157A62]' : 'hover:text-[#162b23]'
                }`}
              >
                {copiedId === msg.id ? (
                  <>
                    <Check className={iconSizeClass} />
                    <span className="text-[11px] font-medium">Tersalin</span>
                  </>
                ) : (
                  <Copy className={iconSizeClass} />
                )}
              </button>
            </div>
          </div>
        );
      })}

      {isSending && (
        <div className={`flex items-center gap-2 py-1 ${compact ? 'text-[11px]' : 'text-xs'} text-[#51645a]`}>
          <span className="inline-flex gap-1">
            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#157A62]" />
            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#157A62] [animation-delay:0.15s]" />
            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#157A62] [animation-delay:0.3s]" />
          </span>
          <span>Agent Rara sedang mengetik...</span>
        </div>
      )}

      <div ref={bottomRef} />
      </div>
    </div>
  );
}
