import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronRight,
  MoreVertical,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import chatItemIcon from '../../assets/icons/chatbot/chat-item.svg';
import closeXIcon from '../../assets/icons/chatbot/close-x.svg';
import AgentRaraMascot from '../../components/chatbot/AgentRaraMascot';
import { revokeAttachmentPreviews } from '../../components/chatbot/attachmentUi';
import ChatComposer from '../../components/chatbot/ChatComposer';
import ChatMessageList from '../../components/chatbot/ChatMessageList';
import ConfirmDeleteModal from '../../components/ui/ConfirmDeleteModal';
import SidebarToggleButton from '../../components/ui/SidebarToggleButton';
import { useChatbotConversations } from '../../hooks/useChatbotConversations';

const DESKTOP_BREAKPOINT_PX = 1024;
const MENU_WIDTH_PX = 160;
const MENU_ESTIMATED_HEIGHT_PX = 116;
const VIEWPORT_PADDING_PX = 12;
const MENU_OFFSET_X_PX = 6;
const MENU_OFFSET_Y_PX = 4;
const DEFAULT_RETURN_PATH = '/dashboard';

// Mencegah open redirect dengan hanya mengizinkan path internal aplikasi selain /chatbot
function resolveSafeInternalPath(candidatePath) {
  if (
    typeof candidatePath === 'string' &&
    candidatePath.startsWith('/') &&
    !candidatePath.startsWith('//') &&
    candidatePath !== '/chatbot'
  ) {
    return candidatePath;
  }
  return DEFAULT_RETURN_PATH;
}

const PROMPT_STARTERS = [
  {
    id: 'starter-stock',
    label: 'Ringkas stok hari ini',
    prompt: 'Ringkas kondisi stok gudang hari ini.',
  },
  {
    id: 'starter-restock',
    label: 'Prioritas restock',
    prompt: 'Tampilkan daftar barang yang perlu diprioritaskan untuk restock.',
  },
  {
    id: 'starter-draft',
    label: 'Buat draft pesanan pemasok',
    prompt: 'Buatkan draft pesan pemesanan barang ke pemasok untuk stok yang kritis.',
  },
];

function groupConversationsByRecency(conversations) {
  if (conversations.length === 0) return [];

  const sortedItems = [...conversations].sort((a, b) => {
    if (Boolean(a.isPinned) !== Boolean(b.isPinned)) {
      return a.isPinned ? -1 : 1;
    }
    return new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime();
  });

  return [{ key: 'all', label: 'Semua', items: sortedItems }];
}

export default function ChatbotPage() {
  const location = useLocation();
  const navigate = useNavigate();

  const returnPath = resolveSafeInternalPath(location.state?.from);

  const {
    conversations,
    setActiveConvId,
    activeConversation,
    isSending,
    createNewChat,
    renameConversation,
    togglePinConversation,
    deleteConversation,
    toggleFeedback,
    sendMessage,
    editMessage,
  } = useChatbotConversations(location.state?.activeConvId ?? null, {
    startEmptyIfUnset: true,
  });

  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);
  const [isDesktopNavOpen, setIsDesktopNavOpen] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState([]);
  const attachmentsRef = useRef(attachments);

  useEffect(() => {
    attachmentsRef.current = attachments;
  }, [attachments]);

  useEffect(() => {
    return () => revokeAttachmentPreviews(attachmentsRef.current);
  }, []);

  const [openMenu, setOpenMenu] = useState(null);
  const [renamingConvId, setRenamingConvId] = useState(null);
  const [renamingTitle, setRenamingTitle] = useState('');
  const [deleteTargetConv, setDeleteTargetConv] = useState(null);
  const menuContainerRef = useRef(null);

  useEffect(() => {
    document.title = 'Agent Rara - Firaza';
  }, []);

  useEffect(() => {
    if (!openMenu) return undefined;
    const handleClickOutside = (event) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(event.target)) {
        setOpenMenu(null);
      }
    };
    const handleCloseOnResize = () => setOpenMenu(null);
    window.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('resize', handleCloseOnResize);
    return () => {
      window.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('resize', handleCloseOnResize);
    };
  }, [openMenu]);

  const handleToggleNav = () => {
    if (window.innerWidth >= DESKTOP_BREAKPOINT_PX) {
      setIsDesktopNavOpen((prev) => !prev);
    } else {
      setIsMobileNavOpen((prev) => !prev);
    }
  };

  const filteredConversations = useMemo(() => {
    const normalized = searchQuery.trim().toLowerCase();
    if (!normalized) return conversations;
    return conversations.filter((conv) =>
      conv.title.toLowerCase().includes(normalized),
    );
  }, [conversations, searchQuery]);

  const conversationSections = useMemo(
    () => groupConversationsByRecency(filteredConversations),
    [filteredConversations],
  );

  const handleCreateNewChat = () => {
    revokeAttachmentPreviews(attachments);
    createNewChat();
    setInput('');
    setAttachments([]);
    setIsMobileNavOpen(false);
  };

  const handleSelectConversation = (convId) => {
    setActiveConvId(convId);
    setOpenMenu(null);
    setIsMobileNavOpen(false);
  };

  const handleToggleConvMenu = (event, convId) => {
    event.stopPropagation();
    if (openMenu?.convId === convId) {
      setOpenMenu(null);
      return;
    }

    const rect = event.currentTarget.getBoundingClientRect();
    const canPlaceRight =
      rect.right + MENU_WIDTH_PX + VIEWPORT_PADDING_PX <= window.innerWidth;
    const left = canPlaceRight
      ? rect.right + MENU_OFFSET_X_PX
      : Math.max(VIEWPORT_PADDING_PX, rect.right - MENU_WIDTH_PX);
    const maxTop = window.innerHeight - MENU_ESTIMATED_HEIGHT_PX - VIEWPORT_PADDING_PX;
    const top = Math.max(VIEWPORT_PADDING_PX, Math.min(rect.top - MENU_OFFSET_Y_PX, maxTop));

    setOpenMenu({ convId, top, left });
  };

  const handleStartRename = (conv) => {
    setOpenMenu(null);
    setRenamingConvId(conv.id);
    setRenamingTitle(conv.title);
  };

  const handleCommitRename = (convId) => {
    if (renamingTitle.trim()) {
      renameConversation(convId, renamingTitle);
    }
    setRenamingConvId(null);
    setRenamingTitle('');
  };

  const handleConfirmDelete = () => {
    if (!deleteTargetConv) return;
    deleteConversation(deleteTargetConv.id);
    setDeleteTargetConv(null);
  };

  const handleSend = async (overrideText) => {
    const textToSend = String(overrideText ?? input).trim();
    const filesToSend = overrideText ? [] : attachments;
    if ((!textToSend && filesToSend.length === 0) || isSending) return;

    if (!overrideText) {
      revokeAttachmentPreviews(attachments);
      setInput('');
      setAttachments([]);
    }

    await sendMessage({ text: textToSend, attachments: filesToSend });
  };

  const handleCloseFullPage = () => {
    navigate(returnPath);
  };

  const showStarterView = (activeConversation?.messages?.length ?? 0) === 0;

  return (
    <div className="flex h-screen w-full overflow-hidden bg-white text-[#182A2A]">
      <div
        className={`fixed inset-0 z-30 bg-black/40 transition-opacity duration-300 ease-in-out lg:hidden ${
          isMobileNavOpen ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
        onClick={() => setIsMobileNavOpen(false)}
        aria-hidden="true"
      />

      <aside
        aria-label="Navigasi percakapan Agent Rara"
        className={`fixed inset-y-0 left-0 z-40 flex w-[244px] shrink-0 flex-col overflow-hidden border-r border-[#e3eae5] bg-[#f8faf8] transition-[width,transform,opacity,border-color] duration-300 ease-in-out ${
          isMobileNavOpen ? 'translate-x-0' : '-translate-x-full'
        } lg:static lg:h-full lg:translate-x-0 ${
          isDesktopNavOpen
            ? 'lg:w-[244px] lg:opacity-100'
            : 'lg:pointer-events-none lg:w-0 lg:border-r-0 lg:opacity-0'
        }`}
      >
        <div className="flex h-full w-[244px] shrink-0 flex-col gap-6 pt-[22px]">
          <div className="flex items-center gap-2.5 px-5">
            <div className="h-[42px] w-[42px] shrink-0 overflow-hidden rounded-full">
              <AgentRaraMascot trackCursor={false} />
            </div>
            <div className="min-w-0">
              <p className="text-[17px] leading-[22px] font-bold whitespace-nowrap text-[#162b23]">
                Agent Rara
              </p>
              <p className="text-[9px] leading-[14px] font-semibold tracking-[1.02px] whitespace-nowrap text-[#51645a]">
                ASISTEN INVENTORI
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-2 px-4">
            <div className="relative">
              <Search
                strokeWidth={2.2}
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#6C7B7B]"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Cari percakapan..."
                aria-label="Cari percakapan"
                className="h-9 w-full rounded-[12px] bg-white pr-3 pl-9 text-[12px] text-[#182A2A] ring-1 ring-[#E2E9E6] ring-inset transition-all duration-150 placeholder:text-[#52665b] hover:ring-2 hover:ring-[#83B6A7] focus:bg-white focus:ring-2 focus:ring-[#157A62] focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={handleCreateNewChat}
              className="group inline-flex h-8 w-full cursor-pointer items-center gap-2 rounded-[10px] px-2.5 text-[12px] font-semibold text-[#51645a] ring-inset transition-all duration-150 hover:bg-[#e2e9e6]/55 hover:text-[#162b23] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#157A62]"
            >
              <Plus
                strokeWidth={2.5}
                className="h-3.5 w-3.5 shrink-0 transition-transform duration-300 ease-out group-hover:rotate-90"
              />
              <span>Obrolan Baru</span>
            </button>
          </div>

          <div
            onScroll={() => {
              if (openMenu) setOpenMenu(null);
            }}
            className="scrollbar-thin flex-1 space-y-[18px] overflow-y-auto px-4 pb-5"
          >
            {conversationSections.length === 0 ? (
              <p className="px-2 py-4 text-center text-xs text-[#51645a]">
                {searchQuery.trim()
                  ? 'Percakapan tidak ditemukan.'
                  : 'Belum ada riwayat obrolan.'}
              </p>
            ) : (
              conversationSections.map((section) => (
                <div key={section.key} className="flex flex-col gap-[3px]">
                  <div className="px-2 py-1">
                    <p className="text-[12px] leading-[16px] font-semibold text-[#51645a]">
                      {section.label}
                    </p>
                  </div>

                  {section.items.map((conv) => {
                    const isActive = conv.id === activeConversation?.id;
                    const isMenuOpen = openMenu?.convId === conv.id;
                    const isRenaming = renamingConvId === conv.id;

                    return (
                      <div
                        key={conv.id}
                        className={`group relative flex h-[37px] items-center gap-2.5 rounded-[8px] border px-2 transition-colors ${
                          isActive
                            ? 'border-[#e2e9e6] bg-[#e2e9e6]'
                            : 'border-transparent hover:bg-[#e2e9e6]/55'
                        }`}
                      >
                        <img
                          src={chatItemIcon}
                          alt=""
                          width={16}
                          height={16}
                          className="block shrink-0"
                        />

                        {isRenaming ? (
                          <input
                            type="text"
                            value={renamingTitle}
                            onChange={(event) => setRenamingTitle(event.target.value)}
                            onBlur={() => handleCommitRename(conv.id)}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter') {
                                event.preventDefault();
                                handleCommitRename(conv.id);
                              } else if (event.key === 'Escape') {
                                setRenamingConvId(null);
                                setRenamingTitle('');
                              }
                            }}
                            autoFocus
                            className="min-w-0 flex-1 rounded border border-[#157A62] bg-white px-1.5 py-0.5 text-[12px] font-medium text-[#162b23] focus:outline-none"
                          />
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleSelectConversation(conv.id)}
                            className="flex min-w-0 flex-1 cursor-pointer items-center text-left"
                          >
                            <span className="truncate text-[12px] leading-[17px] font-medium text-[#162b23]">
                              {conv.title}
                            </span>
                          </button>
                        )}

                        {!isRenaming && (
                          <button
                            type="button"
                            onMouseDown={(event) => event.stopPropagation()}
                            onClick={(event) => handleToggleConvMenu(event, conv.id)}
                            aria-label={`Opsi obrolan ${conv.title}`}
                            className={`shrink-0 cursor-pointer rounded p-1 text-[#51645a] transition-opacity hover:bg-black/5 hover:text-[#162b23] ${
                              conv.isPinned || isActive || isMenuOpen
                                ? 'opacity-100'
                                : 'opacity-100 lg:opacity-0 lg:group-hover:opacity-100 lg:focus:opacity-100'
                            }`}
                          >
                            {conv.isPinned && !isMenuOpen ? (
                              <>
                                <Pin className="h-3.5 w-3.5 group-hover:hidden" />
                                <MoreVertical className="hidden h-3.5 w-3.5 group-hover:block" />
                              </>
                            ) : (
                              <MoreVertical className="h-3.5 w-3.5" />
                            )}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))
            )}
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col bg-white">
        <header className="flex h-[68px] shrink-0 items-center justify-between border-b border-[#ebefec] bg-white px-4 sm:px-7">
          <div className="flex items-center gap-3">
            <SidebarToggleButton
              isOpen={isMobileNavOpen}
              onToggle={handleToggleNav}
            />
            <nav aria-label="Lokasi halaman" className="flex items-center gap-2 text-[13px]">
              <button
                type="button"
                onClick={handleCloseFullPage}
                className="cursor-pointer font-medium text-[#51645a] transition-colors hover:text-[#162b23]"
              >
                Workspace
              </button>
              <ChevronRight className="h-3.5 w-3.5 text-[#B7C0BE]" />
              <span className="font-semibold text-[#162b23]">Agent Rara</span>
            </nav>
          </div>

          <button
            type="button"
            onClick={handleCloseFullPage}
            aria-label="Tutup halaman Agent Rara"
            title="Tutup"
            className="cursor-pointer rounded-[8px] transition-opacity hover:opacity-80 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#157A62]"
          >
            <img
              src={closeXIcon}
              alt=""
              width={32}
              height={29}
              className="block shrink-0"
            />
          </button>
        </header>

        {showStarterView ? (
          <div className="scrollbar-thin flex flex-1 flex-col items-center justify-center overflow-y-auto px-4 py-8 sm:px-8">
            <div className="flex w-full max-w-[640px] flex-col items-center text-center">
              <div className="mb-4 h-14 w-14 overflow-hidden rounded-full">
                <AgentRaraMascot />
              </div>

              <h1 className="text-2xl font-semibold tracking-tight text-[#162b23] sm:text-[28px]">
                Apa yang bisa saya bantu?
              </h1>
              <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[#51645a] sm:text-sm">
                Cek stok, tentukan prioritas restock, atau buat draft pesan untuk pemasok. Mulai dengan pertanyaanmu.
              </p>

              <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
                {PROMPT_STARTERS.map((starter) => (
                  <button
                    key={starter.id}
                    type="button"
                    onClick={() => handleSend(starter.prompt)}
                    className="cursor-pointer rounded-full border border-[#e2e9e6] bg-white px-4 py-2 text-xs font-medium text-[#162b23] transition-colors hover:border-[#83B6A7] hover:bg-[#f8faf8] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#157A62]"
                  >
                    {starter.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="flex min-h-0 w-full flex-1 flex-col">
            <ChatMessageList
              messages={activeConversation?.messages ?? []}
              isSending={isSending}
              onEditPrompt={editMessage}
              onFeedback={toggleFeedback}
              innerClassName="mx-auto w-full max-w-[824px]"
            />
          </div>
        )}

        <div className="mx-auto flex w-full max-w-[824px] shrink-0 flex-col gap-3 px-4 pt-2 pb-[22px] sm:px-4">
          <div className="mx-auto w-full max-w-[792px]">
            <ChatComposer
              input={input}
              onInputChange={setInput}
              attachments={attachments}
              onAttachmentsChange={setAttachments}
              onSubmit={() => handleSend()}
              isSending={isSending}
            />
          </div>
          <p className="text-center text-[11px] leading-[16px] text-[#506458]">
            Jawaban AI bisa keliru. Periksa kembali data sebelum mengambil keputusan.
          </p>
        </div>
      </div>

      {/* Dirender fixed di luar overflow-y-auto agar menu tidak menambah scrollHeight daftar riwayat */}
      {openMenu && (() => {
        const targetConv = conversations.find((conv) => conv.id === openMenu.convId);
        if (!targetConv) return null;

        return (
          <div
            ref={menuContainerRef}
            style={{ top: `${openMenu.top}px`, left: `${openMenu.left}px` }}
            className="fixed z-50 w-40 rounded-lg border border-[#e2e9e6] bg-white p-1 shadow-lg"
          >
            <button
              type="button"
              onClick={() => {
                togglePinConversation(targetConv.id);
                setOpenMenu(null);
              }}
              className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-[#162b23] transition-colors hover:bg-[#f0f4f2]"
            >
              {targetConv.isPinned ? (
                <>
                  <PinOff className="h-3.5 w-3.5 text-[#51645a]" />
                  <span>Lepas Sematan</span>
                </>
              ) : (
                <>
                  <Pin className="h-3.5 w-3.5 text-[#51645a]" />
                  <span>Sematkan</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => handleStartRename(targetConv)}
              className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-[#162b23] transition-colors hover:bg-[#f0f4f2]"
            >
              <Pencil className="h-3.5 w-3.5 text-[#51645a]" />
              <span>Ubah Judul</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setOpenMenu(null);
                setDeleteTargetConv(targetConv);
              }}
              className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-[#C53030] transition-colors hover:bg-red-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Hapus</span>
            </button>
          </div>
        );
      })()}

      <ConfirmDeleteModal
        isOpen={Boolean(deleteTargetConv)}
        onClose={() => setDeleteTargetConv(null)}
        onConfirm={handleConfirmDelete}
        title="Hapus Obrolan"
      >
        <p>
          Apakah Anda yakin ingin menghapus obrolan{' '}
          <span className="font-semibold text-[#343636]">
            {deleteTargetConv?.title}
          </span>
          ? Tindakan ini tidak dapat dibatalkan.
        </p>
      </ConfirmDeleteModal>
    </div>
  );
}
