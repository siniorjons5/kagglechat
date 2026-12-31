import { DEFAULT_GEMINI_MODEL, DEFAULT_SYSTEM_INSTRUCTION } from "../config.ts";
import { getGeminiClient } from "../gemini.ts";
import type {
  ChatProvider,
  IncomingMessage,
  SourceCitation,
  StreamChatRequest,
} from "./types.ts";

function clampMaxOutputTokens(value?: number): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return undefined;
  }
  return Math.min(65536, Math.max(64, Math.round(value)));
}

function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function buildConversationInput(messages: IncomingMessage[]): string {
  if (messages.length <= 1) {
    return messages[0]?.content ?? "";
  }
  const history = messages.slice(0, -1);
  const latest = messages[messages.length - 1];
  const formattedHistory = history
    .map((m) => `${m.role === "user" ? "کاربر" : "دستیار"}: ${m.content}`)
    .join("\n\n");

  return [
    "تاریخچه گفتگوی اخیر برای حفظ زمینه:",
    formattedHistory,
    "---",
    `پیام جدید کاربر:\n${latest.content}`,
  ].join("\n\n");
}

function extractUrlCitations(interaction: unknown): SourceCitation[] {
  if (!interaction || typeof interaction !== "object") return [];
  const steps = (interaction as { steps?: unknown[] }).steps;
  if (!Array.isArray(steps)) return [];

  const byUrl = new Map<string, SourceCitation>();
  for (const step of steps) {
    if (!step || typeof step !== "object") continue;
    const stepObj = step as { type?: string; content?: unknown[] };
    if (stepObj.type !== "model_output" || !Array.isArray(stepObj.content)) {
      continue;
    }
    for (const block of stepObj.content) {
      if (!block || typeof block !== "object") continue;
      const blockObj = block as { type?: string; annotations?: unknown[] };
      if (blockObj.type !== "text" || !Array.isArray(blockObj.annotations)) {
        continue;
      }
      for (const ann of blockObj.annotations) {
        if (!ann || typeof ann !== "object") continue;
        const annObj = ann as { type?: string; url?: string; title?: string };
        if (
          annObj.type === "url_citation" &&
          typeof annObj.url === "string" &&
          isSafeHttpUrl(annObj.url) &&
          !byUrl.has(annObj.url)
        ) {
          byUrl.set(annObj.url, {
            url: annObj.url,
            title: typeof annObj.title === "string" ? annObj.title : undefined,
          });
        }
      }
    }
  }

  return Array.from(byUrl.values()).slice(0, 8);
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

    const ai = getGeminiClient();
    const inputText = buildConversationInput(request.messages);
    const maxOutputTokens = clampMaxOutputTokens(request.maxOutputTokens);
    const useWebSearch = Boolean(request.useWebSearch || request.enableWebSearch);

    const enableThinking = Boolean(request.enableThinking);

    // Note: Sampling parameters like temperature are omitted on gemini-helium
    // per SDK guidance, while still accepted by the request contract for
    // Ollama / OpenAI-compatible backends. Thinking defaults to OFF ("minimal").
    const generationConfig = {
      ...(maxOutputTokens !== undefined
        ? { max_output_tokens: maxOutputTokens }
        : {}),
      thinking_level: enableThinking ? ("high" as const) : ("minimal" as const),
    };

    const tools = useWebSearch ? [{ type: "google_search" as const }] : undefined;

    const imageParts: Array<{ type: "image"; data: string; mime_type: string }> =
      [];

    const pushImage = (rawData: string, rawMime?: string) => {
      let data = rawData.trim();
      let mime = (rawMime || "image/png").trim().toLowerCase();
      if (data.startsWith("data:")) {
        const commaIdx = data.indexOf(",");
        const header = data.slice(5, commaIdx >= 0 ? commaIdx : undefined);
        const matchedMime = header.split(";")[0]?.trim().toLowerCase();
        if (matchedMime) mime = matchedMime;
        data = commaIdx >= 0 ? data.slice(commaIdx + 1) : "";
      }
      if (!data) return;
      imageParts.push({
        type: "image",
        data,
        mime_type: mime || "image/png",
      });
    };

    if (Array.isArray(request.images) && request.images.length > 0) {
      for (const img of request.images) {
        if (img?.data) {
          pushImage(img.data, img.mimeType);
        }
      }
    } else if (Array.isArray(request.attachments)) {
      for (const att of request.attachments) {
        if (att?.type === "image" && att.data) {
          pushImage(att.data, att.mimeType);
        }
      }
    }

    const interactionInput =
      imageParts.length > 0
        ? [{ type: "text" as const, text: inputText }, ...imageParts]
        : inputText;

    // Using store: false with the exact sliced message history ensures per-chat
    // context limits, global memory edits, per-chat notes, and tone changes
    // apply immediately on every single turn.
    const stream = await ai.interactions.create({
      model,
      input: interactionInput,
      system_instruction: systemInstruction,
      generation_config: generationConfig,
      tools,
      stream: true,
      store: false,
    });

    for await (const event of stream) {
      if (request.signal.aborted) {
        break;
      }

      if (
        event.event_type === "step.delta" &&
        event.delta?.type === "text" &&
        event.delta.text
      ) {
        request.onDelta(event.delta.text);
      } else if (event.event_type === "interaction.completed" && useWebSearch) {
        const sources = extractUrlCitations(event.interaction);
        if (sources.length > 0 && request.onSources) {
          request.onSources(sources);
        }
      }
    }
  },

  resetSession(_sessionId: string): void {
    // Stateless context-sliced mode needs no server session cleanup.
  },
};
