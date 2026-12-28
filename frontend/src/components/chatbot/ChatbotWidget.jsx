import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, History, Maximize2, Plus, X } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useChatbotConversations } from '../../hooks/useChatbotConversations';
import AgentRaraMascot from './AgentRaraMascot';
import { revokeAttachmentPreviews } from './attachmentUi';
import ChatComposer from './ChatComposer';
import ChatMessageList from './ChatMessageList';

export default function ChatbotWidget() {
  const navigate = useNavigate();
  const location = useLocation();

  const [isOpen, setIsOpen] = useState(false);
  const [showGreeting, setShowGreeting] = useState(true);
  const [viewMode, setViewMode] = useState('chat');
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState([]);
  const attachmentsRef = useRef(attachments);

  useEffect(() => {
    attachmentsRef.current = attachments;
  }, [attachments]);

  useEffect(() => {
    return () => revokeAttachmentPreviews(attachmentsRef.current);
  }, []);

  const {
    conversations,
    setActiveConvId,
    activeConversation,
    isSending,
    createNewChat,
    toggleFeedback,
    sendMessage,
    editMessage,
  } = useChatbotConversations();

  const handleOpenDrawer = () => {
    setIsOpen(true);
    setShowGreeting(false);
  };

  const handleExpandToFullPage = () => {
    setIsOpen(false);
    navigate('/chatbot', {
      state: {
        activeConvId: activeConversation?.id ?? null,
        from: location.pathname,
      },
    });
  };

  const handleCreateNewChat = () => {
    revokeAttachmentPreviews(attachments);
    createNewChat();
    setInput('');
    setAttachments([]);
    setViewMode('chat');
  };

  const handleSelectConversation = (convId) => {
    setActiveConvId(convId);
    setViewMode('chat');
  };

  const handleSend = async () => {
    const trimmed = input.trim();
    if ((!trimmed && attachments.length === 0) || isSending) return;

    const sentAttachments = attachments;
    revokeAttachmentPreviews(sentAttachments);
    setInput('');
    setAttachments([]);

    await sendMessage({ text: trimmed, attachments: sentAttachments });
  };

  return (
    <>
      {isOpen && (
        <aside
          role="dialog"
          aria-label="Panel Chat Agent Rara"
          className="fixed top-3 right-3 bottom-3 z-50 flex w-[332px] max-w-[calc(100vw-1.5rem)] flex-col overflow-hidden rounded-[10px] border border-[#b7c0bc] bg-[#f8faf8] shadow-2xl"
        >
          <div className="flex items-center justify-end gap-1.5 px-2.5 pt-2">
            <button
              type="button"
              onClick={handleExpandToFullPage}
              aria-label="Buka halaman penuh Agent Rara"
              title="Buka Penuh"
              className="cursor-pointer rounded-md p-1 text-[#162b23] transition-colors hover:bg-[#e2e9e6]"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              aria-label="Tutup panel Agent Rara"
              title="Tutup"
              className="cursor-pointer rounded-md p-1 text-[#162b23] transition-colors hover:bg-[#e2e9e6]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex items-center gap-2.5 px-4 pt-1 pb-4">
            <div className="h-10 w-10 sm:h-11 sm:w-11 shrink-0 overflow-hidden rounded-full">
              <AgentRaraMascot trackCursor={false} />
            </div>
            <div className="min-w-0">
              <p className="text-[15px] sm:text-[16px] leading-[19px] font-bold text-[#162b23]">
                Agent Rara
              </p>
              <p className="text-[9px] sm:text-[10px] leading-[13px] font-semibold tracking-[0.95px] text-[#51645a]">
                ASISTEN INVENTORI
              </p>
            </div>
          </div>

          {viewMode === 'chat' ? (
            <>
              <div className="border-y border-[#dce4e0] px-3 py-1">
                <button
                  type="button"
                  onClick={() => setViewMode('history')}
                  className="flex w-full cursor-pointer items-center gap-2 rounded-[8px] px-2 py-2 text-left transition-colors hover:bg-[#e2e9e6]/60"
                >
                  <History className="h-4 w-4 shrink-0 text-[#162b23]" />
                  <span className="truncate text-[12px] leading-[16px] font-medium text-[#162b23]">
                    {activeConversation?.title || 'Obrolan Baru'}
                  </span>
                </button>
              </div>

              <ChatMessageList
                messages={activeConversation?.messages ?? []}
                isSending={isSending}
                onEditPrompt={editMessage}
                onFeedback={toggleFeedback}
                compact
              />

              <div className="px-3.5 pt-1.5 pb-2.5">
                <ChatComposer
                  input={input}
                  onInputChange={setInput}
                  attachments={attachments}
                  onAttachmentsChange={setAttachments}
                  onSubmit={handleSend}
                  isSending={isSending}
                  compact
                />
                <p className="mt-2 text-center text-[10px] leading-[14px] text-[#506458]">
                  Jawaban AI bisa keliru. Periksa kembali data sebelum mengambil keputusan.
                </p>
              </div>
            </>
          ) : (
            <div className="flex flex-1 flex-col overflow-hidden pb-4">
              <div className="flex items-center justify-between border-y border-[#dce4e0] px-3.5 py-1.5">
                <button
                  type="button"
                  onClick={() => setViewMode('chat')}
                  className="flex cursor-pointer items-center gap-1 rounded-lg py-1 pr-2 text-[12px] leading-[16px] font-medium text-[#162b23] transition-colors hover:bg-[#e2e9e6]/60"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  <span>Kembali</span>
                </button>

                <button
                  type="button"
                  onClick={handleCreateNewChat}
                  className="flex cursor-pointer items-center gap-1.5 rounded-[8px] px-2 py-1 text-[12px] leading-[16px] font-medium text-[#162b23] transition-colors hover:bg-[#e2e9e6]/60"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Obrolan Baru</span>
                </button>
              </div>

              <div className="flex items-center justify-between px-4 pt-3.5 pb-2.5">
                <h2 className="text-[12.5px] leading-[16px] font-medium text-[#162b23]">
                  Riwayat Obrolan
                </h2>
                <span className="inline-flex min-w-[48px] items-center justify-center rounded-[3px] border border-[#e2e9e6] bg-white px-2 py-0.5 text-[11px] leading-[15px] font-medium text-[#162b23]">
                  {conversations.length}
                </span>
              </div>

              <div className="scrollbar-thin flex-1 space-y-2 overflow-y-auto px-4">
                {conversations.map((conv) => {
                  const isActive = conv.id === activeConversation?.id;
                  return (
                    <button
                      key={conv.id}
                      type="button"
                      onClick={() => handleSelectConversation(conv.id)}
                      className={`w-full cursor-pointer truncate rounded-[8px] border border-[#e2e9e6] px-2.5 py-2 text-left text-[11.5px] leading-[16px] font-medium text-[#162b23] transition-colors ${
                        isActive
                          ? 'bg-[#e2e9e6]'
                          : 'bg-transparent hover:bg-[#e2e9e6]/50'
                      }`}
                    >
                      {conv.title}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </aside>
      )}

      {!isOpen && (
        <div className="fixed right-4 bottom-50 z-[25] flex items-end gap-3 sm:right-6 lg:bottom-6">
          {showGreeting && (
            <div className="group relative hidden max-w-[230px] rounded-2xl rounded-br-sm border border-[#e2e9e6] bg-white px-4 py-2 shadow-lg lg:block">
              <button
                type="button"
                onClick={() => setShowGreeting(false)}
                aria-label="Tutup sapaan"
                className="absolute -top-2 -left-2 flex h-5 w-5 cursor-pointer items-center justify-center rounded-full bg-slate-200 text-[10px] leading-none text-slate-600 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-slate-300"
              >
                ×
              </button>
              <button
                type="button"
                onClick={handleOpenDrawer}
                className="cursor-pointer text-left text-xs leading-relaxed text-[#51645a]"
              >
                <span className="block font-semibold text-[#162b23]">
                  Halo! Aku Agent Rara
                </span>
                Ada yang bisa kubantu soal stok?
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={handleOpenDrawer}
            aria-label="Buka Agent Rara"
            className="flex h-12 w-12 sm:h-14 sm:w-14 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-full shadow-lg ring-2 ring-white transition-transform hover:scale-105 focus:ring-4 focus:ring-[#F89B8C]/40 focus:outline-none active:scale-95"
          >
            <AgentRaraMascot className="h-full w-full" />
          </button>
        </div>
      )}
    </>
  );
}
