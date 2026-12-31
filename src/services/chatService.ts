import type {
  ChatAttachment,
  ChatMessage,
  ChatSettings,
  StreamEvent,
} from "../types/chat.ts";
import type { ServerProfile } from "../types/workspace.ts";
import { streamExternalChat } from "../utils/endpointClient.ts";
import { buildAttachmentPayload } from "../utils/fileParser.ts";

export interface SendChatStreamParams {
  sessionId: string;
  messages: Pick<ChatMessage, "role" | "content">[];
  settings: ChatSettings;
  activeServer?: ServerProfile | null;
  systemPrompt?: string;
  maxOutputTokens?: number;
  modelContextTokens?: number;
  temperature?: number;
  useWebSearch?: boolean;
  enableThinking?: boolean;
  useStreaming?: boolean;
  onModelDetected?: (info: {
    model: string;
    providerType?: ServerProfile["providerType"];
  }) => void;
  attachments?: ChatAttachment[];
  signal: AbortSignal;
  onEvent: (event: StreamEvent) => void;
}

function attachParsedContentToMessages(
  messages: Pick<ChatMessage, "role" | "content">[],
  attachments?: ChatAttachment[]
): {
  messages: Pick<ChatMessage, "role" | "content">[];
  images: Array<{ base64: string; dataUrl: string; mimeType: string }>;
} {
  if (!attachments || attachments.length === 0 || messages.length === 0) {
    return { messages, images: [] };
  }

  let lastUserIdx = -1;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i].role === "user") {
      lastUserIdx = i;
      break;
    }
  }
  if (lastUserIdx < 0) {
    return { messages, images: [] };
  }

  const built = buildAttachmentPayload(
    messages[lastUserIdx].content,
    attachments
  );

  const nextMessages = messages.map((msg, idx) =>
    idx === lastUserIdx ? { ...msg, content: built.content } : msg
  );

  return { messages: nextMessages, images: built.images };
}

/**
 * Streams chat completions either directly to the active external
 * Ollama/OpenAI-compatible endpoint (works in standalone Electron .exe and web)
 * or via the local Express /api/chat Gemini proxy.
 */
export async function sendChatStream(params: SendChatStreamParams): Promise<void> {
  const maxOutputTokens =
    typeof params.maxOutputTokens === "number" && params.maxOutputTokens > 0
      ? params.maxOutputTokens
      : undefined;
  const modelContextTokens =
    typeof params.modelContextTokens === "number" && params.modelContextTokens > 0
      ? params.modelContextTokens
      : undefined;
  const useWebSearch = Boolean(
    params.useWebSearch ?? params.settings.enableWebSearch
  );
  const enableThinking = Boolean(params.enableThinking);
  const prepared = attachParsedContentToMessages(
    params.messages,
    params.attachments
  );

  // Direct external server routing (Ollama / OpenAI-compatible tunnels)
  if (params.activeServer && params.activeServer.providerType !== "gemini") {
    const resolvedModel =
      params.activeServer.activeModel?.trim() ||
      params.activeServer.model?.trim() ||
      "";

    await streamExternalChat({
      endpoint: params.activeServer.endpoint,
      providerType: params.activeServer.providerType,
      model: resolvedModel,
      messages: prepared.messages,
      currentImages: prepared.images.length > 0 ? prepared.images : undefined,
      systemPrompt:
        params.systemPrompt || params.settings.systemPrompt || undefined,
      maxOutputTokens,
      modelContextTokens,
      temperature: params.temperature,
      enableThinking,
      useStreaming: Boolean(params.useStreaming),
      onModelDetected: params.onModelDetected,
      signal: params.signal,
      onEvent: params.onEvent,
    });
    return;
  }

  let response: Response;
  try {
    response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId: params.sessionId,
        messages: prepared.messages,
        provider: params.settings.provider,
        model: params.settings.model,
        systemPrompt:
          params.systemPrompt || params.settings.systemPrompt || undefined,
        ...(maxOutputTokens !== undefined
          ? { maxOutputTokens, num_predict: maxOutputTokens }
          : {}),
        temperature: params.temperature,
        useWebSearch,
        enableWebSearch: useWebSearch,
        enableThinking,
        localEndpoint: params.settings.localEndpoint || undefined,
        images:
          prepared.images.length > 0
            ? prepared.images.map((img) => ({
                data: img.base64,
                mimeType: img.mimeType,
              }))
            : undefined,
        attachments: params.attachments?.map(
          ({
            data: _data,
            previewUrl: _preview,
            audioFile: _audio,
            extractedImages: _imgs,
            extractedText: _txt,
            ...rest
          }) => rest
        ),
      }),
      signal: params.signal,
    });
  } catch (error) {
    if (params.signal.aborted) return;
    const msg = error instanceof Error ? error.message : String(error);
    params.onEvent({
      type: "error",
      message:
        window.location.protocol === "file:"
          ? `در نسخه ویندوز (.exe)، سرور داخلی Gemini در دسترس نیست. لطفاً یک سرور Ollama یا OpenAI را در بخش «سرورها و اکانت‌ها» فعال کنید. (${msg})`
          : `خطای شبکه در اتصال به /api/chat: ${msg}`,
    });
    return;
  }

  if (!response.ok) {
    const rawBody = await response.text().catch(() => "");
    let errorMessage = `HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ""}`;
    try {
      const json = JSON.parse(rawBody) as { error?: string };
      if (json?.error) {
        errorMessage = `${errorMessage}: ${json.error}`;
      } else if (rawBody.trim()) {
        errorMessage = `${errorMessage}: ${rawBody.trim().slice(0, 400)}`;
      }
    } catch {
      if (rawBody.trim()) {
        errorMessage = `${errorMessage}: ${rawBody.trim().slice(0, 400)}`;
      }
    }
    params.onEvent({ type: "error", message: errorMessage });
    return;
  }

  if (!response.body) {
    params.onEvent({
      type: "error",
      message: "پاسخ استریم از سرور دریافت نشد.",
    });
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  let receivedDone = false;

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split("\n\n");
      buffer = blocks.pop() ?? "";

      for (const block of blocks) {
        const line = block
          .split("\n")
          .find((entry) => entry.startsWith("data:"));
        if (!line) continue;

        const payloadStr = line.slice(5).trim();
        if (!payloadStr) continue;

        try {
          const event = JSON.parse(payloadStr) as StreamEvent;
          if (event.type === "done") {
            receivedDone = true;
          }
          params.onEvent(event);
        } catch {
          // ignore malformed event chunk
        }
      }
    }

    // Flush trailing buffered chunk if any
    const trailing = decoder.decode();
    if (trailing) {
      buffer += trailing;
    }
    if (buffer.trim().startsWith("data:")) {
      const payloadStr = buffer.trim().slice(5).trim();
      try {
        const event = JSON.parse(payloadStr) as StreamEvent;
        if (event.type === "done") {
          receivedDone = true;
        }
        params.onEvent(event);
      } catch {
        // ignore trailing incomplete JSON
      }
    }

    if (!receivedDone && !params.signal.aborted) {
      params.onEvent({ type: "done" });
    }
  } finally {
    reader.releaseLock();
  }
}

export async function resetChatSession(sessionId: string): Promise<void> {
  try {
    await fetch("/api/chat/reset", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId }),
    });
  } catch {
    // Non-blocking cleanup; client still generates a fresh session ID.
  }
}
