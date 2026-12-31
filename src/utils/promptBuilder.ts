import { RESPONSE_LENGTH_PRESETS, TONE_PRESETS } from "../config/defaults.ts";
import { estimateTokens } from "../hooks/useResponseTimer.ts";
import type {
  ChatMessage,
  GlobalMemoryItem,
  PerChatSettings,
} from "../types/chat.ts";

export function getCurrentDateStrings(now = new Date()): {
  shamsi: string;
  gregorian: string;
} {
  try {
    const persianParts = new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    }).formatToParts(now);

    const pick = (type: Intl.DateTimeFormatPartTypes) =>
      persianParts.find((part) => part.type === type)?.value ?? "";

    const shamsi = [pick("weekday"), pick("day"), pick("month"), pick("year")]
      .filter(Boolean)
      .join(" ");

    const gregorian = new Intl.DateTimeFormat("en-US", {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(now);

    return { shamsi, gregorian };
  } catch {
    return { shamsi: now.toISOString().slice(0, 10), gregorian: now.toISOString() };
  }
}

function formatCurrentDateContext(now = new Date()): string {
  const { shamsi, gregorian } = getCurrentDateStrings(now);
  return `[تاریخ و ساعت دقیق سیستم کاربر]\nامروز به تاریخ شمسی: ${shamsi}\nامروز به تاریخ میلادی: ${gregorian}\nاگر کاربر درباره تاریخ امروز، دیروز، فردا یا روز هفته پرسید، دقیقاً از همین تاریخ واقعی استفاده کن و هرگز مقدار جایگزین یا فرضی ننویس.`;
}

/**
 * Composes systemInstruction strictly in the required order:
 * [Current Date/Time] + [Active Global Memory] + [Per-Chat Memory] + [Tone & Custom Instruction] + [Response Length]
 */
export function composeSystemInstruction(params: {
  globalMemory: GlobalMemoryItem[];
  perChatSettings: PerChatSettings;
  isExternalServer?: boolean;
}): string {
  const sections: string[] = [];

  // 0. Exact local system date/time (Shamsi + Gregorian)
  sections.push(formatCurrentDateContext());

  // 1. Active Global Memory (unless disabled for this chat)
  if (!params.perChatSettings.disableGlobalMemory) {
    const activeItems = params.globalMemory
      .filter((item) => item.enabled && item.content.trim().length > 0)
      .map((item) => `- ${item.content.trim()}`);

    if (activeItems.length > 0) {
      sections.push(
        `[حافظه کلی و ترجیحات دائمی کاربر]\n${activeItems.join("\n")}`
      );
    }
  }

  // 2. Per-Chat Temporary Memory / Notes
  const chatMemory = params.perChatSettings.perChatMemory.trim();
  if (chatMemory) {
    sections.push(`[حافظه موقت و قوانین اختصاصی این گفتگو]\n${chatMemory}`);
  }

  // 3. Tone preset + Custom tone instruction
  const tonePreset = TONE_PRESETS.find(
    (preset) => preset.id === params.perChatSettings.tonePreset
  );
  const toneLines: string[] = [];
  if (tonePreset) {
    toneLines.push(tonePreset.instruction);
  }
  const customTone = params.perChatSettings.customToneInstruction.trim();
  if (customTone) {
    toneLines.push(`دستورالعمل سفارشی لحن: ${customTone}`);
  }
  if (toneLines.length > 0) {
    sections.push(`[لحن و سبک پاسخ‌دهی]\n${toneLines.join("\n")}`);
  }

  // 4. Desired response length instruction (soft guidance instead of hard truncation)
  const lengthPreset = RESPONSE_LENGTH_PRESETS.find(
    (preset) => preset.id === params.perChatSettings.responseLength
  );
  if (lengthPreset) {
    sections.push(`[طول پاسخ مورد نظر]\n${lengthPreset.instruction}`);
  }

  // 5. Honesty guardrail when web search toggle is ON on an external server without search tools
  if (params.perChatSettings.useWebSearch && params.isExternalServer) {
    sections.push(
      "[وضعیت جستجوی وب]\nدر این اتصال خارجی (Ollama / OpenAI)، ابزار جستجوی زنده اینترنت متصل نیست. اگر کاربر اطلاعات لحظه‌ای وب (مثل اخبار روز یا قیمت لحظه‌ای) خواست، صادقانه اعلام کن به جستجوی زنده وب دسترسی نداری و هرگز عبارت جایگزین یا اطلاعات ساختگی تولید نکن."
    );
  }

  return sections.join("\n\n");
}

export interface SlicedContextResult {
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  totalValidMessages: number;
  estimatedTokens: number;
}

/**
 * Slices conversation history according to per-chat message limit
 * and optional max token budget while always preserving the latest message.
 */
export function sliceMessagesForContext(
  allMessages: Array<Pick<ChatMessage, "role" | "content" | "error">>,
  perChatSettings: Pick<
    PerChatSettings,
    "contextWindowLimit" | "maxContextTokens"
  >
): SlicedContextResult {
  const valid = allMessages
    .filter((m) => !m.error && m.content.trim().length > 0)
    .map((m) => ({ role: m.role, content: m.content }));

  if (valid.length === 0) {
    return { messages: [], totalValidMessages: 0, estimatedTokens: 0 };
  }

  const limit = perChatSettings.contextWindowLimit;
  const byCount = limit === "all" ? valid : valid.slice(-limit);

  const tokenBudget =
    typeof perChatSettings.maxContextTokens === "number" &&
    perChatSettings.maxContextTokens > 0
      ? perChatSettings.maxContextTokens
      : 0;

  if (tokenBudget === 0) {
    const estimatedTokens = byCount.reduce(
      (sum, m) => sum + estimateTokens(m.content),
      0
    );
    return {
      messages: byCount,
      totalValidMessages: valid.length,
      estimatedTokens,
    };
  }

  // Walk backward from the latest message until tokenBudget is reached.
  const selected: Array<{ role: "user" | "assistant"; content: string }> = [];
  let tokenTotal = 0;

  for (let i = byCount.length - 1; i >= 0; i -= 1) {
    const msg = byCount[i];
    const msgTokens = estimateTokens(msg.content);
    if (selected.length > 0 && tokenTotal + msgTokens > tokenBudget) {
      break;
    }
    selected.unshift(msg);
    tokenTotal += msgTokens;
  }

  return {
    messages: selected,
    totalValidMessages: valid.length,
    estimatedTokens: tokenTotal,
  };
}
