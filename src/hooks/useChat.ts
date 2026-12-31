import { useCallback, useEffect, useRef, useState } from "react";
import { DEFAULT_CHAT_SETTINGS, STORAGE_KEYS } from "../config/defaults.ts";
import { resetChatSession, sendChatStream } from "../services/chatService.ts";
import type { ChatAttachment, ChatMessage, ChatSettings } from "../types/chat.ts";
import { useResponseTimer } from "./useResponseTimer.ts";

function createId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function loadSessionId(): string {
  try {
    const existing = window.localStorage.getItem(STORAGE_KEYS.sessionId);
    if (existing && existing.trim()) return existing;
    const fresh = createId();
    window.localStorage.setItem(STORAGE_KEYS.sessionId, fresh);
    return fresh;
  } catch {
    return createId();
  }
}

function loadMessages(): ChatMessage[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.messages);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ChatMessage[];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (m) =>
          m &&
          typeof m.id === "string" &&
          (m.role === "user" || m.role === "assistant") &&
          typeof m.content === "string"
      )
      .map((m) => ({ ...m, isStreaming: false }));
  } catch {
    return [];
  }
}

export function useChat() {
  const [messages, setMessages] = useState<ChatMessage[]>(() => loadMessages());
  const [settings, setSettings] = useState<ChatSettings>(DEFAULT_CHAT_SETTINGS);
  const [isStreaming, setIsStreaming] = useState(false);

  const sessionIdRef = useRef<string>(loadSessionId());
  const abortControllerRef = useRef<AbortController | null>(null);
  const timer = useResponseTimer();

  useEffect(() => {
    try {
      const toPersist = messages.map((m) => ({
        ...m,
        isStreaming: false,
      }));
      window.localStorage.setItem(STORAGE_KEYS.messages, JSON.stringify(toPersist));
    } catch {
      // Ignore storage quota errors cleanly.
    }
  }, [messages]);

  const stopGenerating = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    const finalMs = timer.stop();
    setIsStreaming(false);
    setMessages((prev) =>
      prev.map((msg) =>
        msg.isStreaming
          ? { ...msg, isStreaming: false, durationMs: finalMs }
          : msg
      )
    );
  }, [timer]);

  const sendMessage = useCallback(
    async (rawText: string, attachments?: ChatAttachment[]) => {
      const text = rawText.trim();
      if (!text || isStreaming) return;

      const userMessage: ChatMessage = {
        id: createId(),
        role: "user",
        content: text,
        createdAt: Date.now(),
        attachments,
      };

      const assistantMessageId = createId();
      const assistantPlaceholder: ChatMessage = {
        id: assistantMessageId,
        role: "assistant",
        content: "",
        createdAt: Date.now(),
        isStreaming: true,
      };

      const historyPayload = [
        ...messages
          .filter((m) => !m.error && m.content.trim().length > 0)
          .map((m) => ({ role: m.role, content: m.content })),
        { role: "user" as const, content: text },
      ];

      setMessages((prev) => [...prev, userMessage, assistantPlaceholder]);
      setIsStreaming(true);
      timer.start();

      const abortController = new AbortController();
      abortControllerRef.current = abortController;

      let finalized = false;
      const finalizeAssistant = (patch?: Partial<ChatMessage>) => {
        if (finalized) return;
        finalized = true;
        const durationMs = timer.stop();
        setIsStreaming(false);
        if (abortControllerRef.current === abortController) {
          abortControllerRef.current = null;
        }
        setMessages((prev) =>
          prev.map((msg) =>
            msg.id === assistantMessageId
              ? {
                  ...msg,
                  ...patch,
                  isStreaming: false,
                  durationMs,
                }
              : msg
          )
        );
      };

      try {
        await sendChatStream({
          sessionId: sessionIdRef.current,
          messages: historyPayload,
          settings,
          attachments,
          signal: abortController.signal,
          onEvent: (event) => {
            if (event.type === "delta") {
              setMessages((prev) =>
                prev.map((msg) =>
                  msg.id === assistantMessageId
                    ? { ...msg, content: msg.content + event.text }
                    : msg
                )
              );
            } else if (event.type === "error") {
              finalizeAssistant({
                error: true,
                content: event.message,
              });
            } else if (event.type === "done") {
              finalizeAssistant();
            }
          },
        });

        finalizeAssistant();
      } catch (error) {
        if (abortController.signal.aborted) {
          return;
        }
        const message =
          error instanceof Error
            ? error.message
            : "خطا در ارتباط با سرور. لطفاً دوباره تلاش کنید.";
        finalizeAssistant({
          error: true,
          content: message,
        });
      }
    },
    [isStreaming, messages, settings, timer]
  );

  const startNewChat = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }

    const oldSessionId = sessionIdRef.current;
    const newSessionId = createId();
    sessionIdRef.current = newSessionId;
    try {
      window.localStorage.setItem(STORAGE_KEYS.sessionId, newSessionId);
      window.localStorage.removeItem(STORAGE_KEYS.messages);
    } catch {
      // ignore storage errors
    }

    void resetChatSession(oldSessionId);
    setMessages([]);
    setIsStreaming(false);
    timer.reset();
  }, [timer]);

  useEffect(() => {
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, []);

  return {
    messages,
    settings,
    setSettings,
    isStreaming,
    timer,
    sendMessage,
    stopGenerating,
    startNewChat,
  };
}
