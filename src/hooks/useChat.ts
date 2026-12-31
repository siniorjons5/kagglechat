import { useCallback, useEffect, useRef, useState } from "react";
import { DEFAULT_CHAT_SETTINGS, STORAGE_KEYS } from "../config/defaults.ts";
import { resetChatSession, sendChatStream } from "../services/chatService.ts";
import type {
  ChatAttachment,
  ChatMessage,
  ChatSettings,
  GlobalMemoryItem,
  PerChatSettings,
} from "../types/chat.ts";
import type { ServerProfile } from "../types/workspace.ts";
import {
  composeSystemInstruction,
  sliceMessagesForContext,
} from "../utils/promptBuilder.ts";
import {
  calculateTokensPerSec,
  estimateTokens,
  useResponseTimer,
} from "./useResponseTimer.ts";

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

export interface SendMessageOptions {
  attachments?: ChatAttachment[];
  globalMemory: GlobalMemoryItem[];
  perChatSettings: PerChatSettings;
  activeServer?: ServerProfile | null;
  onModelDetected?: (info: {
    model: string;
    providerType?: ServerProfile["providerType"];
  }) => void;
}

export function useChat() {
  const [messages, setMessages] = useState<ChatMessage[]>(() => loadMessages());
  const [settings, setSettings] = useState<ChatSettings>(DEFAULT_CHAT_SETTINGS);
  const [sessionId, setSessionId] = useState<string>(() => loadSessionId());
  const [isStreaming, setIsStreaming] = useState(false);

  const sessionIdRef = useRef<string>(sessionId);
  sessionIdRef.current = sessionId;

  const abortControllerRef = useRef<AbortController | null>(null);
  const streamMetaRef = useRef<{
    sendStartedAt: number;
    firstTokenAt: number | null;
    accumulatedText: string;
    accumulatedThinking: string;
  }>({
    sendStartedAt: 0,
    firstTokenAt: null,
    accumulatedText: "",
    accumulatedThinking: "",
  });
  const timer = useResponseTimer();

  useEffect(() => {
    try {
      const toPersist = messages.map((m) => ({
        ...m,
        isStreaming: false,
        attachments: m.attachments?.map(
          ({ data: _data, previewUrl: _preview, ...meta }) => meta
        ),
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
    const meta = streamMetaRef.current;
    const tokenCount = estimateTokens(meta.accumulatedText);
    const generationMs =
      meta.firstTokenAt !== null
        ? Math.max(80, performance.now() - meta.firstTokenAt)
        : finalMs;
    const tokensPerSec = calculateTokensPerSec(tokenCount, generationMs);

    setIsStreaming(false);
    setMessages((prev) =>
      prev.map((msg) =>
        msg.isStreaming
          ? {
              ...msg,
              isStreaming: false,
              durationMs: finalMs,
              tokenCount,
              tokensPerSec,
            }
          : msg
      )
    );
  }, [timer]);

  const sendMessage = useCallback(
    async (rawText: string, options: SendMessageOptions) => {
      const text = rawText.trim();
      if (!text || isStreaming) return;

      const userMessage: ChatMessage = {
        id: createId(),
        role: "user",
        content: text,
        createdAt: Date.now(),
        attachments:
          options.attachments && options.attachments.length > 0
            ? options.attachments
            : undefined,
      };

      const assistantMessageId = createId();
      const assistantPlaceholder: ChatMessage = {
        id: assistantMessageId,
        role: "assistant",
        content: "",
        createdAt: Date.now(),
        isStreaming: true,
      };

      // Slice message history according to per-chat context window limits while
      // keeping the full conversation visible on screen.
      const contextSlice = sliceMessagesForContext(
        [...messages, userMessage],
        options.perChatSettings
      );

      // Strict systemInstruction order:
      // [Active Global Memory] + [Per-Chat Memory] + [Tone & Custom Instruction]
      const systemPrompt = composeSystemInstruction({
        globalMemory: options.globalMemory,
        perChatSettings: options.perChatSettings,
      });

      streamMetaRef.current = {
        sendStartedAt: performance.now(),
        firstTokenAt: null,
        accumulatedText: "",
        accumulatedThinking: "",
      };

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
        const meta = streamMetaRef.current;
        const finalContent =
          typeof patch?.content === "string"
            ? patch.content
            : meta.accumulatedText;
        const isError = Boolean(patch?.error);
        const tokenCount = isError ? 0 : estimateTokens(finalContent);
        const firstTokenMs =
          meta.firstTokenAt !== null
            ? Math.max(1, meta.firstTokenAt - meta.sendStartedAt)
            : undefined;
        const generationMs =
          meta.firstTokenAt !== null
            ? Math.max(80, durationMs - (firstTokenMs ?? 0))
            : durationMs;
        const tokensPerSec = isError
          ? undefined
          : calculateTokensPerSec(tokenCount, generationMs);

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
                  firstTokenMs,
                  tokenCount: isError ? undefined : tokenCount,
                  tokensPerSec,
                }
              : msg
          )
        );
      };

      try {
        await sendChatStream({
          sessionId: sessionIdRef.current,
          messages: contextSlice.messages,
          settings: {
            ...settings,
            enableWebSearch: options.perChatSettings.useWebSearch,
          },
          activeServer: options.activeServer,
          systemPrompt,
          maxOutputTokens: options.perChatSettings.maxOutputTokens,
          temperature: options.perChatSettings.temperature,
          useWebSearch: options.perChatSettings.useWebSearch,
          enableThinking: Boolean(options.perChatSettings.enableThinking),
          onModelDetected: options.onModelDetected,
          attachments: options.attachments,
          signal: abortController.signal,
          onEvent: (event) => {
            if (event.type === "thinking") {
              streamMetaRef.current.accumulatedThinking += event.text;
              setMessages((prev) =>
                prev.map((msg) =>
                  msg.id === assistantMessageId
                    ? {
                        ...msg,
                        thinking: streamMetaRef.current.accumulatedThinking,
                      }
                    : msg
                )
              );
            } else if (event.type === "delta") {
              const now = performance.now();
              if (streamMetaRef.current.firstTokenAt === null) {
                streamMetaRef.current.firstTokenAt = now;
              }
              streamMetaRef.current.accumulatedText += event.text;
              const liveTokens = estimateTokens(
                streamMetaRef.current.accumulatedText
              );
              const genElapsed = Math.max(
                80,
                now - streamMetaRef.current.firstTokenAt
              );
              const liveTps = calculateTokensPerSec(liveTokens, genElapsed);

              setMessages((prev) =>
                prev.map((msg) =>
                  msg.id === assistantMessageId
                    ? {
                        ...msg,
                        content: streamMetaRef.current.accumulatedText,
                        tokenCount: liveTokens,
                        tokensPerSec: liveTps,
                      }
                    : msg
                )
              );
            } else if (event.type === "sources") {
              setMessages((prev) =>
                prev.map((msg) =>
                  msg.id === assistantMessageId
                    ? { ...msg, sources: event.sources }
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
    setSessionId(newSessionId);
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
    sessionId,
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
