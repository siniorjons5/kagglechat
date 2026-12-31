import type { StreamEvent } from "../types/chat.ts";
import type { ServerCategory, ServerProviderType } from "../types/workspace.ts";

const KNOWN_ENDPOINT_SUFFIXES = [
  "/v1/chat/completions",
  "/api/chat",
  "/api/tags",
  "/v1/models",
  "/health",
  "/chat",
];

/**
 * Normalizes a server endpoint down to its clean Base URL:
 * - Prepends https:// when protocol is missing
 * - Strips trailing slashes and known API path suffixes
 */
export function normalizeBaseUrl(rawUrl: string): string {
  let value = rawUrl.trim();
  if (!value) return "";

  if (!/^https?:\/\//i.test(value)) {
    value = `https://${value}`;
  }

  value = value.replace(/\/+$/, "");

  let stripped = true;
  while (stripped) {
    stripped = false;
    const lower = value.toLowerCase();
    for (const suffix of KNOWN_ENDPOINT_SUFFIXES) {
      if (lower.endsWith(suffix)) {
        value = value.slice(0, value.length - suffix.length).replace(/\/+$/, "");
        stripped = true;
        break;
      }
    }
  }

  return value;
}

/**
 * Builds request headers for external tunnels.
 * Sends ngrok-skip-browser-warning ONLY for ngrok URLs so Cloudflare Tunnel
 * CORS preflight checks never fail.
 */
export function buildEndpointHeaders(
  url: string,
  extra: Record<string, string> = {}
): Record<string, string> {
  const headers: Record<string, string> = { ...extra };
  if (url.toLowerCase().includes("ngrok")) {
    headers["ngrok-skip-browser-warning"] = "true";
  }
  return headers;
}

export interface DirectServerTestResult {
  ok: boolean;
  baseUrl: string;
  statusCode?: number;
  latencyMs: number;
  activeModel?: string;
  detectedModels?: string[];
  message: string;
}

function truncateErrorBody(text: string, max = 400): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return "";
  return clean.length > max ? `${clean.slice(0, max)}...` : clean;
}

async function fetchJsonProbe(
  url: string,
  timeoutMs = 7000
): Promise<{
  ok: boolean;
  status: number;
  statusText: string;
  json?: unknown;
  rawText: string;
  errorMessage?: string;
}> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      method: "GET",
      headers: buildEndpointHeaders(url, {
        Accept: "application/json, text/plain, */*",
      }),
      signal: controller.signal,
    });
    window.clearTimeout(timeoutId);

    const rawText = await response.text().catch(() => "");
    let json: unknown;
    try {
      json = rawText ? JSON.parse(rawText) : undefined;
    } catch {
      json = undefined;
    }

    return {
      ok: response.ok,
      status: response.status,
      statusText: response.statusText,
      json,
      rawText,
    };
  } catch (error) {
    window.clearTimeout(timeoutId);
    const message =
      error instanceof Error
        ? error.name === "AbortError"
          ? `Timeout after ${timeoutMs}ms`
          : error.message
        : String(error);
    return {
      ok: false,
      status: 0,
      statusText: "",
      rawText: "",
      errorMessage: message,
    };
  }
}

/**
 * Tests connection directly against an external Ollama / OpenAI-compatible /
 * ComfyUI endpoint and auto-detects the active model in exact priority order:
 * 1) GET {baseUrl}/health -> data.model
 * 2) GET {baseUrl}/v1/models -> data.data[0].id
 * 3) GET {baseUrl}/api/tags -> data.models[0].name
 */
export async function testExternalServerDirect(params: {
  endpoint: string;
  category: ServerCategory;
  providerType: ServerProviderType;
}): Promise<DirectServerTestResult> {
  const startedAt = performance.now();
  const baseUrl = normalizeBaseUrl(params.endpoint);

  if (!baseUrl) {
    return {
      ok: false,
      baseUrl: "",
      latencyMs: 0,
      message: "آدرس Endpoint سرور وارد نشده است.",
    };
  }

  let activeModel: string | undefined;
  const modelSet = new Set<string>();
  let anyOk = false;
  let lastStatus: number | undefined;
  const errorDetails: string[] = [];

  const recordError = (path: string, res: Awaited<ReturnType<typeof fetchJsonProbe>>) => {
    if (res.errorMessage) {
      errorDetails.push(`${path}: ${res.errorMessage}`);
    } else {
      const snippet = truncateErrorBody(res.rawText, 180);
      errorDetails.push(
        `${path}: HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ""}${snippet ? ` - ${snippet}` : ""}`
      );
    }
  };

  // Step 1: GET {baseUrl}/health -> data.model
  const healthRes = await fetchJsonProbe(`${baseUrl}/health`);
  if (healthRes.ok) {
    anyOk = true;
    lastStatus = healthRes.status;
    const data = healthRes.json as { model?: unknown } | undefined;
    if (data && typeof data.model === "string" && data.model.trim()) {
      activeModel = data.model.trim();
      modelSet.add(activeModel);
    }
  } else {
    lastStatus = healthRes.status || lastStatus;
    recordError("/health", healthRes);
  }

  // Step 2: GET {baseUrl}/v1/models -> data.data[0].id
  const modelsRes = await fetchJsonProbe(`${baseUrl}/v1/models`);
  if (modelsRes.ok) {
    anyOk = true;
    lastStatus = modelsRes.status;
    const data = modelsRes.json as { data?: Array<{ id?: unknown }> } | undefined;
    if (data && Array.isArray(data.data)) {
      for (const item of data.data) {
        if (item && typeof item.id === "string" && item.id.trim()) {
          modelSet.add(item.id.trim());
        }
      }
      const firstId = data.data[0]?.id;
      if (!activeModel && typeof firstId === "string" && firstId.trim()) {
        activeModel = firstId.trim();
      }
    }
  } else {
    lastStatus = modelsRes.status || lastStatus;
    recordError("/v1/models", modelsRes);
  }

  // Step 3: GET {baseUrl}/api/tags -> data.models[0].name
  const tagsRes = await fetchJsonProbe(`${baseUrl}/api/tags`);
  if (tagsRes.ok) {
    anyOk = true;
    lastStatus = tagsRes.status;
    const data = tagsRes.json as
      | { models?: Array<{ name?: unknown; model?: unknown }> }
      | undefined;
    if (data && Array.isArray(data.models)) {
      for (const item of data.models) {
        const candidate =
          typeof item?.name === "string"
            ? item.name.trim()
            : typeof item?.model === "string"
              ? item.model.trim()
              : "";
        if (candidate) {
          modelSet.add(candidate);
        }
      }
      const firstName = data.models[0]?.name;
      if (!activeModel && typeof firstName === "string" && firstName.trim()) {
        activeModel = firstName.trim();
      }
    }
  } else {
    lastStatus = tagsRes.status || lastStatus;
    recordError("/api/tags", tagsRes);
  }

  const latencyMs = Math.max(1, Math.round(performance.now() - startedAt));
  const detectedModels = Array.from(modelSet);

  if (anyOk) {
    const modelNote = activeModel
      ? ` · مدل فعال: ${activeModel}`
      : " · مدل خودکار شناسایی نشد";
    return {
      ok: true,
      baseUrl,
      statusCode: lastStatus,
      latencyMs,
      activeModel,
      detectedModels: detectedModels.length > 0 ? detectedModels : undefined,
      message: `اتصال موفق (${latencyMs}ms)${modelNote}`,
    };
  }

  return {
    ok: false,
    baseUrl,
    statusCode: lastStatus,
    latencyMs,
    message: `خطا در اتصال به ${baseUrl} | ${errorDetails.join(" || ")}`,
  };
}

export interface StreamExternalChatParams {
  endpoint: string;
  providerType: ServerProviderType;
  model: string;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  systemPrompt?: string;
  maxOutputTokens?: number;
  temperature?: number;
  signal: AbortSignal;
  onEvent: (event: StreamEvent) => void;
}

/**
 * Streams chat completions directly to OpenAI-compatible (/v1/chat/completions)
 * or native Ollama (/api/chat) endpoints with full explicit error reporting.
 */
export async function streamExternalChat(
  params: StreamExternalChatParams
): Promise<void> {
  const baseUrl = normalizeBaseUrl(params.endpoint);
  if (!baseUrl) {
    params.onEvent({
      type: "error",
      message: "آدرس Endpoint سرور فعال نامعتبر یا خالی است.",
    });
    return;
  }

  const model = params.model.trim();
  if (!model) {
    params.onEvent({
      type: "error",
      message:
        "نام مدل فعال مشخص نیست. لطفاً ابتدا در بخش «سرورها و اکانت‌ها» دکمه «تست اتصال» را بزنید تا مدل به‌صورت خودکار شناسایی شود.",
    });
    return;
  }

  const isOpenAI = params.providerType === "openai-compatible";
  const targetUrl = isOpenAI
    ? `${baseUrl}/v1/chat/completions`
    : `${baseUrl}/api/chat`;

  const formattedMessages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [];
  if (params.systemPrompt && params.systemPrompt.trim()) {
    formattedMessages.push({
      role: "system",
      content: params.systemPrompt.trim(),
    });
  }
  for (const m of params.messages) {
    formattedMessages.push({ role: m.role, content: m.content });
  }

  const bodyPayload = isOpenAI
    ? {
        model,
        messages: formattedMessages,
        stream: true,
        ...(typeof params.maxOutputTokens === "number"
          ? { max_tokens: params.maxOutputTokens }
          : {}),
        ...(typeof params.temperature === "number"
          ? { temperature: params.temperature }
          : {}),
      }
    : {
        model,
        messages: formattedMessages,
        stream: true,
        options: {
          ...(typeof params.maxOutputTokens === "number"
            ? { num_predict: params.maxOutputTokens }
            : {}),
          ...(typeof params.temperature === "number"
            ? { temperature: params.temperature }
            : {}),
        },
      };

  let response: Response;
  try {
    response = await fetch(targetUrl, {
      method: "POST",
      headers: buildEndpointHeaders(targetUrl, {
        "Content-Type": "application/json",
        Accept: isOpenAI
          ? "text/event-stream, application/json"
          : "application/x-ndjson, application/json",
      }),
      body: JSON.stringify(bodyPayload),
      signal: params.signal,
    });
  } catch (error) {
    if (params.signal.aborted) return;
    const message = error instanceof Error ? error.message : String(error);
    params.onEvent({
      type: "error",
      message: `خطای شبکه در اتصال به ${targetUrl}: ${message}`,
    });
    return;
  }

  if (!response.ok) {
    const rawBody = await response.text().catch(() => "");
    const snippet = truncateErrorBody(rawBody, 600);
    params.onEvent({
      type: "error",
      message: `HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ""} از ${targetUrl}${snippet ? `\n${snippet}` : ""}`,
    });
    return;
  }

  const contentType = (response.headers.get("content-type") ?? "").toLowerCase();

  // Fallback for servers that ignore stream: true and return plain JSON
  if (contentType.includes("application/json") && !contentType.includes("ndjson")) {
    const rawText = await response.text().catch(() => "");
    try {
      const json = JSON.parse(rawText) as {
        choices?: Array<{ message?: { content?: string }; text?: string }>;
        message?: { content?: string };
        response?: string;
        error?: string | { message?: string };
      };
      if (json.error) {
        const errMsg =
          typeof json.error === "string"
            ? json.error
            : json.error.message || JSON.stringify(json.error);
        params.onEvent({ type: "error", message: `خطای سرور: ${errMsg}` });
        return;
      }
      const text =
        json.choices?.[0]?.message?.content ??
        json.choices?.[0]?.text ??
        json.message?.content ??
        json.response ??
        "";
      if (text) {
        params.onEvent({ type: "delta", text });
      }
      params.onEvent({ type: "done" });
      return;
    } catch {
      params.onEvent({
        type: "error",
        message: `پاسخ JSON نامعتبر از ${targetUrl}: ${truncateErrorBody(rawText, 400)}`,
      });
      return;
    }
  }

  if (!response.body) {
    params.onEvent({
      type: "error",
      message: `پاسخ استریم از ${targetUrl} دریافت نشد.`,
    });
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  let doneEmitted = false;

  const processLine = (rawLine: string) => {
    const line = rawLine.trim();
    if (!line || line.startsWith(":")) return;

    let payloadStr = line;
    if (line.startsWith("data:")) {
      payloadStr = line.slice(5).trim();
      if (payloadStr === "[DONE]") {
        doneEmitted = true;
        params.onEvent({ type: "done" });
        return;
      }
    }

    if (!payloadStr) return;

    try {
      const parsed = JSON.parse(payloadStr) as {
        choices?: Array<{
          delta?: { content?: string };
          message?: { content?: string };
        }>;
        message?: { content?: string };
        response?: string;
        done?: boolean;
        error?: string | { message?: string };
      };

      if (parsed.error) {
        const errMsg =
          typeof parsed.error === "string"
            ? parsed.error
            : parsed.error.message || JSON.stringify(parsed.error);
        doneEmitted = true;
        params.onEvent({ type: "error", message: `خطای سرور: ${errMsg}` });
        return;
      }

      const deltaText =
        parsed.choices?.[0]?.delta?.content ??
        parsed.message?.content ??
        parsed.response ??
        parsed.choices?.[0]?.message?.content ??
        "";

      if (deltaText) {
        params.onEvent({ type: "delta", text: deltaText });
      }

      if (parsed.done === true && !doneEmitted) {
        doneEmitted = true;
        params.onEvent({ type: "done" });
      }
    } catch {
      // Ignore partial or non-JSON keepalive lines
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        processLine(line);
        if (doneEmitted) return;
      }
    }

    const trailing = decoder.decode();
    if (trailing) buffer += trailing;
    if (buffer.trim()) {
      processLine(buffer);
    }

    if (!doneEmitted && !params.signal.aborted) {
      params.onEvent({ type: "done" });
    }
  } catch (error) {
    if (!params.signal.aborted) {
      const message = error instanceof Error ? error.message : String(error);
      params.onEvent({
        type: "error",
        message: `خطا در خواندن استریم از ${targetUrl}: ${message}`,
      });
    }
  } finally {
    reader.releaseLock();
  }
}
