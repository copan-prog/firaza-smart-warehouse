import { useEffect, useRef } from 'react';
import { ArrowUp, Mic, Paperclip, Square, X } from 'lucide-react';
import { useSpeechRecognition } from '../../hooks/useSpeechRecognition';
import { useToast } from '../../hooks/useToast';
import {
  ALLOWED_ATTACHMENT_EXTENSIONS,
  MAX_ATTACHMENT_COUNT,
  downloadAttachment,
  getAttachmentBadgeStyle,
  registerAttachmentFile,
  validateAttachmentBatch,
} from '../../services/aiService';
import { getAttachmentIcon } from './attachmentUi';

const WAVEFORM_BAR_COUNT = 28;
const WAVEFORM_BARS = Array.from({ length: WAVEFORM_BAR_COUNT }, (_, idx) => idx);
const WAVEFORM_PHASE_MODULO = 7;
const WAVEFORM_PHASE_STEP_SEC = 0.12;
const BYTES_PER_KB = 1024;
const COMPACT_MAX_TEXTAREA_PX = 96;
const FULL_MAX_TEXTAREA_PX = 120;

export default function ChatComposer({
  input,
  onInputChange,
  attachments = [],
  onAttachmentsChange,
  onSubmit,
  isSending,
  placeholder = 'Tulis pertanyaan untuk Rara...',
  compact = false,
}) {
  const fileInputRef = useRef(null);
  const textareaRef = useRef(null);
  const inputRef = useRef(input);
  const { showToast } = useToast();

  useEffect(() => {
    inputRef.current = input;
  }, [input]);

  const {
    isListening,
    isSpeaking,
    isSupported,
    stopListening,
    toggleListening,
  } = useSpeechRecognition({
    onTranscript: (transcript) => {
      const current = inputRef.current.trim();
      const nextValue = current ? `${current} ${transcript}` : transcript;
      onInputChange(nextValue);
    },
    onError: (message) => {
      showToast(message, 'error');
    },
  });

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const maxHeight = compact ? COMPACT_MAX_TEXTAREA_PX : FULL_MAX_TEXTAREA_PX;
    el.style.height = `${Math.min(el.scrollHeight, maxHeight)}px`;
  }, [input, compact, isListening]);

  const handleFileChange = (event) => {
    const selectedFiles = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (selectedFiles.length === 0) return;

    const { accepted, errors } = validateAttachmentBatch(attachments, selectedFiles);
    if (errors.length > 0) {
      showToast(errors[0], 'error');
    }
    if (accepted.length === 0) return;

    const newAttachments = accepted.map((file) => {
      registerAttachmentFile(file);
      return {
        id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: file.name,
        size: file.size,
        type: file.type,
        previewUrl: file.type.startsWith('image/') ? URL.createObjectURL(file) : null,
      };
    });

    onAttachmentsChange([...attachments, ...newAttachments]);
  };

  const handleRemoveAttachment = (attachmentId) => {
    const target = attachments.find((item) => item.id === attachmentId);
    if (target?.previewUrl) {
      URL.revokeObjectURL(target.previewUrl);
    }
    onAttachmentsChange(attachments.filter((item) => item.id !== attachmentId));
  };

  const handleSubmitForm = () => {
    if (isListening) {
      stopListening();
    }
    onSubmit();
  };

  const handleKeyDown = (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      if ((input.trim() || attachments.length > 0) && !isSending) {
        handleSubmitForm();
      }
    }
  };

  const hasAttachments = attachments.length > 0;
  const canSend = Boolean((input.trim() || hasAttachments) && !isSending);
  const isAttachmentFull = attachments.length >= MAX_ATTACHMENT_COUNT;

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (canSend) {
          handleSubmitForm();
        }
      }}
      className={`border border-[#d3e1d8] bg-white transition-colors focus-within:border-[#157A62] ${
        compact
          ? 'rounded-[16px] px-3 pt-2.5 pb-2 shadow-xs'
          : 'rounded-[16px] px-[15px] py-[13px] shadow-[0_5px_12px_rgba(33,74,54,0.06)]'
      }`}
    >
      {hasAttachments && (
        <div className="mb-2 flex flex-col gap-1.5">
          {attachments.map((item) => {
            const badgeStyle = getAttachmentBadgeStyle(item.name);
            const IconComponent = getAttachmentIcon(badgeStyle.kind);

            return (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-[#e2e9e6] bg-[#f8faf8] px-2.5 py-1.5"
              >
                <button
                  type="button"
                  onClick={() => downloadAttachment(item)}
                  title="Klik untuk mengunduh file"
                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
                >
                  {item.previewUrl ? (
                    <img
                      src={item.previewUrl}
                      alt={item.name}
                      className="h-7 w-7 shrink-0 rounded-md object-cover"
                    />
                  ) : (
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${badgeStyle.containerClass} ${badgeStyle.iconClass}`}
                    >
                      <IconComponent className="h-3.5 w-3.5" />
                    </span>
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-[11px] font-medium text-[#162b23] hover:underline">
                      {item.name}
                    </p>
                    <p className="text-[10px] text-[#51645a]">
                      {Math.max(1, Math.round(item.size / BYTES_PER_KB))} KB
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => handleRemoveAttachment(item.id)}
                  aria-label={`Hapus lampiran ${item.name}`}
                  className="shrink-0 cursor-pointer rounded-full p-1 text-[#51645a] transition-colors hover:bg-[#e2e9e6] hover:text-[#162b23]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {isListening ? (
        <div className="flex min-h-[44px] items-center py-1">
          <div
            aria-label={isSpeaking ? 'Mendeteksi suara' : 'Menunggu suara'}
            className="flex h-5 w-full items-center justify-between gap-[3px] px-1"
          >
            {WAVEFORM_BARS.map((barIdx) => (
              <span
                key={barIdx}
                className={`w-[2px] rounded-full bg-[#157A62] transition-[height,opacity] duration-150 ${
                  isSpeaking ? 'rara-wave-bar h-3.5' : 'h-[4px] opacity-40'
                }`}
                style={
                  isSpeaking
                    ? { animationDelay: `${(barIdx % WAVEFORM_PHASE_MODULO) * WAVEFORM_PHASE_STEP_SEC}s` }
                    : undefined
                }
              />
            ))}
          </div>
        </div>
      ) : (
        <textarea
          ref={textareaRef}
          rows={2}
          value={input}
          onChange={(event) => onInputChange(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className={`scrollbar-thin w-full resize-none bg-transparent text-[#162b23] placeholder:text-[#5b6c62] focus:outline-none ${
            compact ? 'text-[12.5px] leading-[18px]' : 'text-[14px] leading-[20px]'
          }`}
        />
      )}

      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={ALLOWED_ATTACHMENT_EXTENSIONS.join(',')}
        onChange={handleFileChange}
        className="hidden"
      />

      <div className="mt-1.5 flex items-center justify-between">
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={isSending || isAttachmentFull}
          aria-label="Lampirkan file"
          title={isAttachmentFull ? `Maks ${MAX_ATTACHMENT_COUNT} file` : 'Lampirkan file'}
          className={
            compact
              ? 'cursor-pointer rounded-lg p-1.5 text-[#51645a] transition-colors hover:bg-[#f0f4f2] hover:text-[#162b23] disabled:cursor-not-allowed disabled:opacity-50'
              : 'inline-flex cursor-pointer items-center gap-[7px] rounded-[8px] border border-[#dfe8e1] bg-white px-[10px] py-[6px] text-[12px] leading-[18px] font-medium text-[#506458] transition-colors hover:border-[#83B6A7] hover:bg-[#f8faf8] hover:text-[#162b23] disabled:cursor-not-allowed disabled:opacity-50'
          }
        >
          <Paperclip className="h-4 w-4 shrink-0" />
          {!compact && <span>Lampirkan</span>}
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleListening}
            disabled={isSending}
            aria-label={isListening ? 'Hentikan mikrofon' : 'Gunakan mikrofon'}
            title={
              !isSupported
                ? 'Browser tidak mendukung voice-to-text'
                : isListening
                  ? 'Berhenti'
                  : 'Bicara'
            }
            className={`flex cursor-pointer items-center justify-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
              compact ? 'h-[27px] w-[27px]' : 'h-[34px] w-[34px]'
            } ${
              isListening
                ? 'bg-[#e2e9e6] text-[#162b23] hover:bg-[#d3ddd8]'
                : 'text-[#51645a] hover:bg-[#f0f4f2] hover:text-[#162b23]'
            }`}
          >
            {isListening ? (
              <Square
                className={compact ? 'h-3 w-3 fill-current' : 'h-3.5 w-3.5 fill-current'}
              />
            ) : (
              <Mic className={compact ? 'h-4 w-4' : 'h-[18px] w-[18px]'} />
            )}
          </button>

          <button
            type="submit"
            disabled={!canSend}
            aria-label="Kirim pesan"
            className={`flex items-center justify-center text-white transition-colors ${
              compact ? 'h-[27px] w-[27px] rounded-[7px]' : 'h-[34px] w-[34px] rounded-[10px]'
            } ${
              canSend
                ? 'cursor-pointer bg-[#157A62] hover:bg-[#116450]'
                : 'cursor-not-allowed bg-[#157A62]/70 opacity-75'
            }`}
          >
            <ArrowUp className={compact ? 'h-3.5 w-3.5' : 'h-4 w-4'} strokeWidth={2.5} />
          </button>
        </div>
      </div>
    </form>
  );
}
