import type {
  ChatAttachment,
  ChatMessage,
  ChatSettings,
  StreamEvent,
} from "../types/chat.ts";

export interface SendChatStreamParams {
  sessionId: string;
  messages: Pick<ChatMessage, "role" | "content">[];
  settings: ChatSettings;
  attachments?: ChatAttachment[];
  signal: AbortSignal;
  onEvent: (event: StreamEvent) => void;
}

/**
 * Streams a chat completion over Server-Sent Events from the backend proxy.
 * Uses UTF-8 streaming decoding so multi-byte Persian characters never split.
 */
export async function sendChatStream(params: SendChatStreamParams): Promise<void> {
  const response = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      sessionId: params.sessionId,
      messages: params.messages,
      provider: params.settings.provider,
      model: params.settings.model,
      systemPrompt: params.settings.systemPrompt || undefined,
      enableWebSearch: params.settings.enableWebSearch,
      localEndpoint: params.settings.localEndpoint || undefined,
      attachments: params.attachments,
    }),
    signal: params.signal,
  });

  if (!response.ok) {
    let errorMessage = "خطا در ارسال درخواست به سرور.";
    try {
      const json = (await response.json()) as { error?: string };
      if (json?.error) {
        errorMessage = json.error;
      }
    } catch {
      // keep fallback error message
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
