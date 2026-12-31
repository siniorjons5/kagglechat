import { DEFAULT_GEMINI_MODEL, DEFAULT_SYSTEM_INSTRUCTION } from "../config.ts";
import { getGeminiClient } from "../gemini.ts";
import type { ChatProvider, IncomingMessage, StreamChatRequest } from "./types.ts";

// Keeps session -> latest Gemini interaction ID strictly on the server.
// Bounded in size so long-lived processes cannot grow memory unboundedly.
const MAX_SESSIONS = 200;
const sessionInteractionIds = new Map<string, string>();

function setSessionInteractionId(sessionId: string, interactionId: string): void {
  if (!sessionId || !interactionId) return;
  if (sessionInteractionIds.size >= MAX_SESSIONS && !sessionInteractionIds.has(sessionId)) {
    const oldestKey = sessionInteractionIds.keys().next().value;
    if (oldestKey) {
      sessionInteractionIds.delete(oldestKey);
    }
  }
  sessionInteractionIds.set(sessionId, interactionId);
}

function buildFallbackTranscript(messages: IncomingMessage[]): string {
  const recent = messages.slice(-24);
  if (recent.length <= 1) {
    return recent[0]?.content ?? "";
  }
  const history = recent.slice(0, -1);
  const latest = recent[recent.length - 1];
  const formattedHistory = history
    .map((m) => `${m.role === "user" ? "کاربر" : "دستیار"}: ${m.content}`)
    .join("\n\n");

  return [
    "تاریخچه گفتگوی قبلی برای حفظ زمینه:",
    formattedHistory,
    "---",
    `پیام جدید کاربر:\n${latest.content}`,
  ].join("\n\n");
}

function isExpiredOrInvalidSessionError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const status = (error as { status?: number; statusCode?: number }).status
    ?? (error as { status?: number; statusCode?: number }).statusCode;
  const message = String((error as { message?: string }).message ?? "").toLowerCase();
  return (
    status === 404 ||
    (status === 400 &&
      (message.includes("previous_interaction") ||
        message.includes("interaction") ||
        message.includes("not found")))
  );
}

export function formatGeminiErrorMessage(error: unknown): string {
  const status =
    error && typeof error === "object"
      ? (error as { status?: number; statusCode?: number }).status ??
        (error as { status?: number; statusCode?: number }).statusCode
      : undefined;
  const rawMessage =
    error instanceof Error ? error.message : String(error ?? "خطای نامشخص");
  const lower = rawMessage.toLowerCase();

  if (
    status === 403 ||
    lower.includes("permission_denied") ||
    lower.includes("api_key_invalid") ||
    lower.includes("api key")
  ) {
    return "کلید API معتبر نیست یا دسترسی ندارد. لطفاً آن را در بخش Settings > Secrets بررسی کنید.";
  }
  if (status === 429 || lower.includes("resource_exhausted") || lower.includes("quota")) {
    return "سهمیه یا محدودیت نرخ درخواست‌ها تکمیل شده است. کمی صبر کنید یا پلن API را در Settings > Secrets بررسی کنید.";
  }
  if (status === 404 || lower.includes("not_found")) {
    return "مدل انتخاب‌شده در دسترس نیست. لطفاً نام مدل را بررسی کنید.";
  }
  if (lower.includes("fetch failed") || lower.includes("network")) {
    return "ارتباط با سرویس هوش مصنوعی برقرار نشد. لطفاً دوباره تلاش کنید.";
  }
  return rawMessage || "خطا در دریافت پاسخ از مدل.";
}

async function runInteractionStream(params: {
  model: string;
  input: string;
  systemInstruction: string;
  previousInteractionId?: string;
  store?: boolean;
  sessionId: string;
  signal: AbortSignal;
  onDelta: (text: string) => void;
}): Promise<boolean> {
  const ai = getGeminiClient();
  const stream = await ai.interactions.create({
    model: params.model,
    input: params.input,
    system_instruction: params.systemInstruction,
    previous_interaction_id: params.previousInteractionId,
    stream: true,
    store: params.store,
  });

  let emittedAnyText = false;

  for await (const event of stream) {
    if (params.signal.aborted) {
      break;
    }

    if (
      (event.event_type === "interaction.created" ||
        event.event_type === "interaction.completed") &&
      event.interaction?.id
    ) {
      setSessionInteractionId(params.sessionId, event.interaction.id);
    } else if (
      event.event_type === "step.delta" &&
      event.delta?.type === "text" &&
      event.delta.text
    ) {
      emittedAnyText = true;
      params.onDelta(event.delta.text);
    }
  }

  return emittedAnyText;
}

export const geminiProvider: ChatProvider = {
  id: "gemini",

  async streamChat(request: StreamChatRequest): Promise<void> {
    const model = request.model?.trim() || DEFAULT_GEMINI_MODEL;
    const systemInstruction =
      request.systemPrompt?.trim() || DEFAULT_SYSTEM_INSTRUCTION;
    const lastMessage = request.messages[request.messages.length - 1];
    if (!lastMessage || !lastMessage.content.trim()) {
      throw new Error("متن پیام نمی‌تواند خالی باشد.");
    }

    const previousInteractionId = sessionInteractionIds.get(request.sessionId);
    const hasPriorHistory = request.messages.length > 1;

    if (previousInteractionId) {
      try {
        await runInteractionStream({
          model,
          input: lastMessage.content,
          systemInstruction,
          previousInteractionId,
          sessionId: request.sessionId,
          signal: request.signal,
          onDelta: request.onDelta,
        });
        return;
      } catch (err) {
        if (request.signal.aborted) return;
        if (!isExpiredOrInvalidSessionError(err)) {
          throw err;
        }
        // Previous interaction expired or invalidated; clear and fall back cleanly.
        sessionInteractionIds.delete(request.sessionId);
      }
    }

    // Turn 1 or fallback after server restart / TTL expiry
    const inputText = hasPriorHistory
      ? buildFallbackTranscript(request.messages)
      : lastMessage.content;

    await runInteractionStream({
      model,
      input: inputText,
      systemInstruction,
      store: true,
      sessionId: request.sessionId,
      signal: request.signal,
      onDelta: request.onDelta,
    });
  },

  resetSession(sessionId: string): void {
    if (sessionId) {
      sessionInteractionIds.delete(sessionId);
    }
  },
};
