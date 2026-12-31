import type {
  ChatAttachment,
  ChatMessage,
  ChatSettings,
  StreamEvent,
} from "../types/chat.ts";
import type { ServerProfile } from "../types/workspace.ts";
import { streamExternalChat } from "../utils/endpointClient.ts";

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

  // Direct external server routing (Ollama / OpenAI-compatible tunnels)
  if (params.activeServer && params.activeServer.providerType !== "gemini") {
    const resolvedModel =
      params.activeServer.activeModel?.trim() ||
      params.activeServer.model?.trim() ||
      "";
    const currentImages = (params.attachments ?? [])
      .filter((att) => att.type === "image" && (att.data || att.previewUrl))
      .map((att) => {
        const mime = att.mimeType || "image/png";
        const rawDataUrl =
          att.previewUrl || (att.data ? `data:${mime};base64,${att.data}` : "");
        const commaIdx = rawDataUrl.indexOf(",");
        const pureBase64 =
          att.data ||
          (rawDataUrl.startsWith("data:") && commaIdx >= 0
            ? rawDataUrl.slice(commaIdx + 1)
            : rawDataUrl);
        return {
          base64: pureBase64,
          dataUrl: rawDataUrl,
        };
      })
      .filter((img) => Boolean(img.base64) || Boolean(img.dataUrl));

    await streamExternalChat({
      endpoint: params.activeServer.endpoint,
      providerType: params.activeServer.providerType,
      model: resolvedModel,
      messages: params.messages,
      currentImages: currentImages.length > 0 ? currentImages : undefined,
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
        messages: params.messages,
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
        attachments: params.attachments,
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
