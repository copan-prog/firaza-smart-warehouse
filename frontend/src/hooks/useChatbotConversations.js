import { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiError } from '../services/apiClient';
import {
  CHAT_FALLBACK_MESSAGE,
  createNewConversation,
  deriveConversationTitle,
  getMessageAttachments,
  loadConversations,
  saveConversations,
  sendChatPrompt,
  toAttachmentMeta,
} from '../services/aiService';
import { useToast } from './useToast';

const MAX_CONVERSATION_TITLE_LENGTH = 60;

export function useChatbotConversations(
  initialActiveConvId = null,
  { startEmptyIfUnset = false } = {},
) {
  const { showToast } = useToast();

  const [conversations, setConversations] = useState(() => loadConversations());
  const [activeConvId, setActiveConvId] = useState(() => {
    const initial = loadConversations();
    if (
      initialActiveConvId &&
      initial.some((conv) => conv.id === initialActiveConvId)
    ) {
      return initialActiveConvId;
    }
    if (startEmptyIfUnset) {
      return null;
    }
    return initial[0]?.id ?? null;
  });
  const [isSending, setIsSending] = useState(false);

  useEffect(() => {
    saveConversations(conversations);
  }, [conversations]);

  const activeConversation = useMemo(() => {
    if (!activeConvId) return null;
    return conversations.find((conv) => conv.id === activeConvId) ?? null;
  }, [conversations, activeConvId]);

  const createNewChat = useCallback(() => {
    setActiveConvId(null);
  }, []);

  const renameConversation = useCallback((convId, nextTitle) => {
    const cleaned = String(nextTitle ?? '').trim();
    if (!cleaned) return false;

    setConversations((prev) =>
      prev.map((conv) =>
        conv.id === convId
          ? {
              ...conv,
              title: cleaned.slice(0, MAX_CONVERSATION_TITLE_LENGTH),
              updatedAt: new Date().toISOString(),
            }
          : conv,
      ),
    );
    return true;
  }, []);

  const togglePinConversation = useCallback((convId) => {
    setConversations((prev) =>
      prev.map((conv) =>
        conv.id === convId ? { ...conv, isPinned: !conv.isPinned } : conv,
      ),
    );
  }, []);

  const deleteConversation = useCallback(
    (convId) => {
      setConversations((prev) => {
        const nextList = prev.filter((conv) => conv.id !== convId);
        if (activeConvId === convId) {
          setActiveConvId(startEmptyIfUnset ? null : (nextList[0]?.id ?? null));
        }
        return nextList;
      });
    },
    [activeConvId, startEmptyIfUnset],
  );

  const toggleFeedback = useCallback(
    (messageId, value) => {
      if (!activeConversation) return;
      setConversations((prev) =>
        prev.map((conv) => {
          if (conv.id !== activeConversation.id) return conv;
          return {
            ...conv,
            messages: conv.messages.map((msg) =>
              msg.id === messageId
                ? { ...msg, feedback: msg.feedback === value ? null : value }
                : msg,
            ),
          };
        }),
      );
    },
    [activeConversation],
  );

  const requestAssistantReply = useCallback(
    async ({ conversationId, message, attachments, history }) => {
      setIsSending(true);
      try {
        const response = await sendChatPrompt({
          conversationId,
          message,
          attachments,
          history,
        });

        const aiMessage = {
          id: `msg-${Date.now()}-a`,
          role: 'assistant',
          text: response.reply || CHAT_FALLBACK_MESSAGE,
          createdAt: new Date().toISOString(),
          feedback: null,
        };

        setConversations((prev) =>
          prev.map((conv) =>
            conv.id === conversationId
              ? {
                  ...conv,
                  updatedAt: new Date().toISOString(),
                  messages: [...conv.messages, aiMessage],
                }
              : conv,
          ),
        );
      } catch (error) {
        // Hanya tampilkan pesan ApiError yang sudah disanitasi agar tidak membocorkan error internal runtime
        const safeToastMessage =
          error instanceof ApiError
            ? error.message
            : 'Koneksi ke Agent Rara bermasalah.';
        showToast(safeToastMessage, 'error');
        const fallbackMessage = {
          id: `msg-${Date.now()}-f`,
          role: 'assistant',
          text: CHAT_FALLBACK_MESSAGE,
          createdAt: new Date().toISOString(),
          feedback: null,
        };
        setConversations((prev) =>
          prev.map((conv) =>
            conv.id === conversationId
              ? {
                  ...conv,
                  updatedAt: new Date().toISOString(),
                  messages: [...conv.messages, fallbackMessage],
                }
              : conv,
          ),
        );
      } finally {
        setIsSending(false);
      }
    },
    [showToast],
  );

  const sendMessage = useCallback(
    async ({ text = '', attachments = [] }) => {
      const trimmed = String(text).trim();
      if ((!trimmed && attachments.length === 0) || isSending) return false;
      const firstAttachmentName = attachments[0]?.name;

      let targetConvId = activeConversation?.id;
      let currentHistory = activeConversation?.messages ?? [];

      const userMessage = {
        id: `msg-${Date.now()}-u`,
        role: 'user',
        text: trimmed,
        attachments: toAttachmentMeta(attachments),
        createdAt: new Date().toISOString(),
      };

      if (!targetConvId) {
        const fresh = createNewConversation(
          deriveConversationTitle(trimmed, firstAttachmentName),
        );
        fresh.messages = [userMessage];
        targetConvId = fresh.id;
        currentHistory = [];
        setConversations((prev) => [fresh, ...prev]);
        setActiveConvId(fresh.id);
      } else {
        const nextTitle =
          currentHistory.length === 0
            ? deriveConversationTitle(trimmed, firstAttachmentName)
            : activeConversation.title;

        setConversations((prev) =>
          prev.map((conv) =>
            conv.id === targetConvId
              ? {
                  ...conv,
                  title: nextTitle,
                  updatedAt: new Date().toISOString(),
                  messages: [...conv.messages, userMessage],
                }
              : conv,
          ),
        );
      }

      await requestAssistantReply({
        conversationId: targetConvId,
        message: trimmed,
        attachments,
        history: currentHistory,
      });

      return true;
    },
    [activeConversation, isSending, requestAssistantReply],
  );

  const editMessage = useCallback(
    async (messageId, newText) => {
      const trimmed = String(newText ?? '').trim();
      if (!trimmed || isSending || !activeConversation) return false;

      const targetIndex = activeConversation.messages.findIndex(
        (msg) => msg.id === messageId && msg.role === 'user',
      );
      if (targetIndex === -1) return false;

      const priorMessages = activeConversation.messages.slice(0, targetIndex);
      const targetMsg = activeConversation.messages[targetIndex];
      const updatedUserMsg = {
        ...targetMsg,
        text: trimmed,
        editedAt: new Date().toISOString(),
      };

      const nextTitle =
        targetIndex === 0
          ? deriveConversationTitle(trimmed, getMessageAttachments(targetMsg)[0]?.name)
          : activeConversation.title;

      setConversations((prev) =>
        prev.map((conv) =>
          conv.id === activeConversation.id
            ? {
                ...conv,
                title: nextTitle,
                updatedAt: new Date().toISOString(),
                messages: [...priorMessages, updatedUserMsg],
              }
            : conv,
        ),
      );

      await requestAssistantReply({
        conversationId: activeConversation.id,
        message: trimmed,
        attachments: getMessageAttachments(targetMsg),
        history: priorMessages,
      });

      return true;
    },
    [activeConversation, isSending, requestAssistantReply],
  );

  return {
    conversations,
    activeConvId,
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
  };
}
