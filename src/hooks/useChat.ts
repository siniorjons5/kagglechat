import { useCallback, useEffect, useRef, useState } from "react";
import { DEFAULT_CHAT_SETTINGS, STORAGE_KEYS } from "../config/defaults.ts";
import { resetChatSession, sendChatStream } from "../services/chatService.ts";
import type {
  ChatAttachment,
  ChatMessage,
  ChatSettings,
  GlobalMemoryItem,
  PerChatSettings,
  StreamMetrics,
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
  searchUrl?: string;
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
    deltaCount: number;
    accumulatedText: string;
    accumulatedThinking: string;
    serverMetrics?: StreamMetrics;
  }>({
    sendStartedAt: 0,
    firstTokenAt: null,
    deltaCount: 0,
    accumulatedText: "",
    accumulatedThinking: "",
  });
  const flushTimerRef = useRef<number | null>(null);
  const timer = useResponseTimer();

  const clearScheduledFlush = useCallback(() => {
    if (flushTimerRef.current !== null) {
      window.clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
  }, []);

  // Only persist completed message history — never block the main thread with
  // synchronous JSON.stringify + localStorage writes on every streamed token.
  useEffect(() => {
    if (isStreaming) return;
    try {
      const toPersist = messages.map((m) => ({
        ...m,
        isStreaming: false,
        attachments: m.attachments?.map(
          ({
            data: _data,
            previewUrl: _preview,
            extractedText: _text,
            extractedImages: _images,
            audioFile: _audio,
            ...meta
          }) => meta
        ),
      }));
      window.localStorage.setItem(STORAGE_KEYS.messages, JSON.stringify(toPersist));
    } catch {
      // Ignore storage quota errors cleanly.
    }
  }, [messages, isStreaming]);

  const stopGenerating = useCallback(() => {
    clearScheduledFlush();
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    const finalMs = timer.stop();
    const meta = streamMetaRef.current;
    const elapsedTotalMs =
      meta.sendStartedAt > 0
        ? Math.max(finalMs, performance.now() - meta.sendStartedAt)
        : finalMs;
    const serverMetrics = meta.serverMetrics;
    const hasExactEval =
      typeof serverMetrics?.evalCount === "number" &&
      serverMetrics.evalCount > 0 &&
      typeof serverMetrics?.evalDurationNs === "number" &&
      serverMetrics.evalDurationNs > 0;
    const durationMs =
      typeof serverMetrics?.totalDurationNs === "number" &&
      serverMetrics.totalDurationNs > 0
        ? serverMetrics.totalDurationNs / 1e6
        : elapsedTotalMs;
    const tokenCount = hasExactEval
      ? serverMetrics!.evalCount!
      : estimateTokens(meta.accumulatedText);
    const tokensPerSec = hasExactEval
      ? serverMetrics!.evalCount! / (serverMetrics!.evalDurationNs! / 1e9)
      : calculateTokensPerSec(
          tokenCount,
          meta.deltaCount > 1 &&
            meta.firstTokenAt !== null &&
            elapsedTotalMs - (meta.firstTokenAt - meta.sendStartedAt) >= 50
            ? elapsedTotalMs - (meta.firstTokenAt - meta.sendStartedAt)
            : elapsedTotalMs
        );
    const metricsSource = hasExactEval ? "server" : "estimated";

    setIsStreaming(false);
    setMessages((prev) =>
      prev.map((msg) =>
        msg.isStreaming
          ? {
              ...msg,
              content: meta.accumulatedText || msg.content,
              thinking: meta.accumulatedThinking || msg.thinking,
              isStreaming: false,
              durationMs,
              tokenCount,
              tokensPerSec,
              metricsSource,
            }
          : msg
      )
    );
  }, [clearScheduledFlush, timer]);

  const sendMessage = useCallback(
    async (rawText: string, options: SendMessageOptions) => {
      const hasDocs = Boolean(
        options.attachments?.some(
          (att) =>
            (att.extractedText && att.extractedText.trim().length > 0) ||
            (att.extractedImages && att.extractedImages.length > 0)
        )
      );
      const hasImages = Boolean(
        options.attachments?.some(
          (att) =>
            (att.type === "image" && (att.data || att.previewUrl)) ||
            (att.extractedImages && att.extractedImages.length > 0)
        )
      );
      const text =
        rawText.trim() ||
        (hasDocs
          ? "محتوای فایل پیوست‌شده را بررسی و خلاصه کن."
          : hasImages
            ? "این عکس را بررسی و توضیح بده."
            : "");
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

      const isWebOrigin =
        typeof window !== "undefined" &&
        (window.location.protocol === "http:" ||
          window.location.protocol === "https:");

      // Strict systemInstruction order:
      // [Current Date/Time] + [Active Global Memory] + [Per-Chat Memory] + [Tone & Custom Instruction]
      const systemPrompt = composeSystemInstruction({
        globalMemory: options.globalMemory,
        perChatSettings: options.perChatSettings,
        isExternalServer: false,
      });

      streamMetaRef.current = {
        sendStartedAt: performance.now(),
        firstTokenAt: null,
        deltaCount: 0,
        accumulatedText: "",
        accumulatedThinking: "",
        serverMetrics: undefined,
      };

      setMessages((prev) => [...prev, userMessage, assistantPlaceholder]);
      setIsStreaming(true);
      timer.start();

      const abortController = new AbortController();
      abortControllerRef.current = abortController;

      let finalized = false;
      const flushAssistantStreamState = () => {
        flushTimerRef.current = null;
        if (finalized) return;
        const meta = streamMetaRef.current;
        const now = performance.now();
        const genElapsed =
          meta.firstTokenAt !== null ? now - meta.firstTokenAt : 0;
        const liveTokens = meta.accumulatedText
          ? estimateTokens(meta.accumulatedText)
          : undefined;
        const liveTps =
          liveTokens && meta.deltaCount > 1 && genElapsed >= 50
            ? calculateTokensPerSec(liveTokens, genElapsed)
            : undefined;

        setMessages((prev) =>
          prev.map((msg) =>
            msg.id === assistantMessageId
              ? {
                  ...msg,
                  content: meta.accumulatedText,
                  thinking: meta.accumulatedThinking || undefined,
                  tokenCount: liveTokens,
                  tokensPerSec: liveTps,
                  metricsSource: liveTps ? "estimated" : undefined,
                }
              : msg
          )
        );
      };

      const scheduleAssistantFlush = () => {
        if (flushTimerRef.current !== null) return;
        flushTimerRef.current = window.setTimeout(flushAssistantStreamState, 75);
      };

      const finalizeAssistant = (patch?: Partial<ChatMessage>) => {
        if (finalized) return;
        finalized = true;
        clearScheduledFlush();
        const stoppedMs = timer.stop();
        const meta = streamMetaRef.current;
        const clientTotalMs =
          meta.sendStartedAt > 0
            ? Math.max(stoppedMs, performance.now() - meta.sendStartedAt)
            : stoppedMs;
        const serverMetrics = meta.serverMetrics;
        const hasServerTotal =
          typeof serverMetrics?.totalDurationNs === "number" &&
          serverMetrics.totalDurationNs > 0;
        const durationMs = hasServerTotal
          ? serverMetrics!.totalDurationNs! / 1e6
          : clientTotalMs;

        const finalContent =
          typeof patch?.content === "string"
            ? patch.content
            : meta.accumulatedText;
        const isError = Boolean(patch?.error);
        const firstTokenMs =
          meta.firstTokenAt !== null
            ? Math.max(0, meta.firstTokenAt - meta.sendStartedAt)
            : undefined;

        const hasExactServerEval =
          !isError &&
          typeof serverMetrics?.evalCount === "number" &&
          serverMetrics.evalCount > 0 &&
          typeof serverMetrics?.evalDurationNs === "number" &&
          serverMetrics.evalDurationNs > 0;

        let tokenCount: number | undefined;
        let tokensPerSec: number | undefined;
        let metricsSource: "server" | "estimated" | undefined;

        if (!isError) {
          if (hasExactServerEval) {
            tokenCount = serverMetrics!.evalCount!;
            tokensPerSec =
              serverMetrics!.evalCount! / (serverMetrics!.evalDurationNs! / 1e9);
            metricsSource = "server";
          } else {
            tokenCount = estimateTokens(finalContent);
            const streamGenMs =
              meta.deltaCount > 1 && firstTokenMs !== undefined
                ? clientTotalMs - firstTokenMs
                : 0;
            // For non-streaming / single-chunk replies (or ultra-short deltas),
            // use full request-to-body-end time and suppress tok/s below 0.05s.
            const effectiveMs =
              meta.deltaCount > 1 && streamGenMs >= 50
                ? streamGenMs
                : clientTotalMs;
            tokensPerSec = calculateTokensPerSec(tokenCount, effectiveMs);
            metricsSource = "estimated";
          }
        }

        setIsStreaming(false);
        if (abortControllerRef.current === abortController) {
          abortControllerRef.current = null;
        }
        setMessages((prev) =>
          prev.map((msg) =>
            msg.id === assistantMessageId
              ? {
                  ...msg,
                  content: meta.accumulatedText,
                  thinking: meta.accumulatedThinking || undefined,
                  ...patch,
                  isStreaming: false,
                  durationMs,
                  firstTokenMs,
                  tokenCount,
                  tokensPerSec,
                  metricsSource,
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
          modelContextTokens: options.perChatSettings.modelContextTokens,
          temperature: options.perChatSettings.temperature,
          useWebSearch: options.perChatSettings.useWebSearch,
          searchUrl: options.searchUrl,
          enableThinking: Boolean(options.perChatSettings.enableThinking),
          useStreaming: options.perChatSettings.externalStreamMode === "stream",
          onModelDetected: options.onModelDetected,
          attachments: options.attachments,
          signal: abortController.signal,
          onEvent: (event) => {
            if (event.type === "metrics") {
              streamMetaRef.current.serverMetrics = {
                ...streamMetaRef.current.serverMetrics,
                ...event.metrics,
              };
            } else if (event.type === "thinking") {
              streamMetaRef.current.accumulatedThinking += event.text;
              scheduleAssistantFlush();
            } else if (event.type === "delta") {
              const now = performance.now();
              if (streamMetaRef.current.firstTokenAt === null) {
                streamMetaRef.current.firstTokenAt = now;
              }
              streamMetaRef.current.deltaCount += 1;
              streamMetaRef.current.accumulatedText += event.text;
              scheduleAssistantFlush();
            } else if (event.type === "sources") {
              setMessages((prev) =>
                prev.map((msg) =>
                  msg.id === assistantMessageId
                    ? { ...msg, sources: event.sources }
                    : msg
                )
              );
            } else if (event.type === "web-search-status") {
              setMessages((prev) =>
                prev.map((msg) =>
                  msg.id === assistantMessageId
                    ? { ...msg, webSearchMeta: event.meta }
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
    [clearScheduledFlush, isStreaming, messages, settings, timer]
  );

  const startNewChat = useCallback(() => {
    clearScheduledFlush();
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
  }, [clearScheduledFlush, timer]);

  useEffect(() => {
    return () => {
      clearScheduledFlush();
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, [clearScheduledFlush]);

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
