import type { StreamEvent, StreamMetrics } from "../types/chat.ts";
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
  json = true
): Record<string, string> {
  const headers: Record<string, string> = {};
  if (json) {
    headers["Content-Type"] = "application/json";
  }
  if (/ngrok/i.test(url)) {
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
  detectedProviderType?: ServerProviderType;
  detectedModels?: string[];
  message: string;
}

function truncateErrorBody(text: string, max = 400): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return "";
  return clean.length > max ? `${clean.slice(0, max)}...` : clean;
}

function extractOllamaMetrics(payload: {
  eval_count?: unknown;
  eval_duration?: unknown;
  total_duration?: unknown;
}): StreamMetrics | null {
  const evalCount =
    typeof payload.eval_count === "number" &&
    Number.isFinite(payload.eval_count) &&
    payload.eval_count > 0
      ? payload.eval_count
      : undefined;
  const evalDurationNs =
    typeof payload.eval_duration === "number" &&
    Number.isFinite(payload.eval_duration) &&
    payload.eval_duration > 0
      ? payload.eval_duration
      : undefined;
  const totalDurationNs =
    typeof payload.total_duration === "number" &&
    Number.isFinite(payload.total_duration) &&
    payload.total_duration > 0
      ? payload.total_duration
      : undefined;

  if (
    evalCount === undefined &&
    evalDurationNs === undefined &&
    totalDurationNs === undefined
  ) {
    return null;
  }

  return { evalCount, evalDurationNs, totalDurationNs };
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
      headers: buildEndpointHeaders(url, false),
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
 * ComfyUI endpoint and auto-detects the active model & protocol in exact
 * proven working order:
 * 1) GET {baseUrl}/api/tags -> data.models[0].name (ollama)
 * 2) GET {baseUrl}/v1/models -> data.data[0].id (openai-compatible)
 * 3) GET {baseUrl}/health -> data.model (keeps current providerType)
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

  let anyOk = false;
  let lastStatus: number | undefined;
  let detectedProviderType: ServerProviderType | undefined;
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

  const buildSuccess = (
    activeModel: string | undefined,
    detectedModels: string[],
    providerType?: ServerProviderType
  ): DirectServerTestResult => {
    const latencyMs = Math.max(1, Math.round(performance.now() - startedAt));
    const modelNote = activeModel
      ? ` · مدل فعال: ${activeModel}`
      : " · مدل خودکار شناسایی نشد";
    return {
      ok: true,
      baseUrl,
      statusCode: lastStatus,
      latencyMs,
      activeModel,
      detectedProviderType: providerType,
      detectedModels: detectedModels.length > 0 ? detectedModels : undefined,
      message: `اتصال موفق (${latencyMs}ms)${modelNote}`,
    };
  };

  // Step 1: GET {baseUrl}/api/tags -> data.models[0].name (Ollama native)
  const tagsRes = await fetchJsonProbe(`${baseUrl}/api/tags`);
  if (tagsRes.ok) {
    anyOk = true;
    lastStatus = tagsRes.status;
    detectedProviderType = "ollama";
    const modelSet = new Set<string>();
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
      const firstName =
        typeof data.models[0]?.name === "string"
          ? data.models[0].name.trim()
          : typeof data.models[0]?.model === "string"
            ? data.models[0].model.trim()
            : "";
      if (firstName) {
        return buildSuccess(firstName, Array.from(modelSet), "ollama");
      }
    }
  } else {
    lastStatus = tagsRes.status || lastStatus;
    recordError("/api/tags", tagsRes);
  }

  // Step 2: GET {baseUrl}/v1/models -> data.data[0].id (OpenAI-compatible)
  const modelsRes = await fetchJsonProbe(`${baseUrl}/v1/models`);
  if (modelsRes.ok) {
    anyOk = true;
    lastStatus = modelsRes.status;
    detectedProviderType = "openai-compatible";
    const modelSet = new Set<string>();
    const data = modelsRes.json as { data?: Array<{ id?: unknown }> } | undefined;
    if (data && Array.isArray(data.data)) {
      for (const item of data.data) {
        if (item && typeof item.id === "string" && item.id.trim()) {
          modelSet.add(item.id.trim());
        }
      }
      const firstId =
        typeof data.data[0]?.id === "string" ? data.data[0].id.trim() : "";
      if (firstId) {
        return buildSuccess(firstId, Array.from(modelSet), "openai-compatible");
      }
    }
  } else {
    lastStatus = modelsRes.status || lastStatus;
    recordError("/v1/models", modelsRes);
  }

  // Step 3: GET {baseUrl}/health -> data.model (keeps current protocol)
  const healthRes = await fetchJsonProbe(`${baseUrl}/health`);
  if (healthRes.ok) {
    anyOk = true;
    lastStatus = healthRes.status;
    const data = healthRes.json as { model?: unknown } | undefined;
    if (data && typeof data.model === "string" && data.model.trim()) {
      const model = data.model.trim();
      return buildSuccess(model, [model], detectedProviderType ?? params.providerType);
    }
  } else {
    lastStatus = healthRes.status || lastStatus;
    recordError("/health", healthRes);
  }

  const latencyMs = Math.max(1, Math.round(performance.now() - startedAt));

  if (anyOk) {
    return buildSuccess(undefined, [], detectedProviderType);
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
  currentImages?: Array<{
    base64: string;
    dataUrl: string;
  }>;
  systemPrompt?: string;
  maxOutputTokens?: number;
  modelContextTokens?: number;
  temperature?: number;
  enableThinking?: boolean;
  useStreaming?: boolean;
  onModelDetected?: (info: {
    model: string;
    providerType?: ServerProviderType;
  }) => void;
  signal: AbortSignal;
  onEvent: (event: StreamEvent) => void;
}

/**
 * Streams chat completions directly to native Ollama (/api/chat) or
 * OpenAI-compatible (/v1/chat/completions) endpoints.
 * - Uses minimal CORS-safe headers (ngrok-skip-browser-warning only on ngrok).
 * - Auto-detects model & protocol before sending if model is empty.
 * - Sends top-level `think: Boolean(enableThinking)` (default false) to Ollama.
 * - Supports Vision images: pure base64 `images: [...]` on Ollama and
 *   `content: [{ type: "text" }, { type: "image_url", image_url: { url } }]`
 *   on OpenAI-compatible (attached only to the current user message).
 * - Handles both streaming (NDJSON / SSE) and non-streaming JSON responses,
 *   extracting both thinking/reasoning text and assistant reply content.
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

  let model = params.model.trim();
  let effectiveProviderType: ServerProviderType = params.providerType;

  if (!model) {
    const detected = await testExternalServerDirect({
      endpoint: baseUrl,
      category: "text",
      providerType: params.providerType,
    });
    if (params.signal.aborted) return;

    if (detected.ok && detected.activeModel) {
      model = detected.activeModel;
      if (
        detected.detectedProviderType === "ollama" ||
        detected.detectedProviderType === "openai-compatible"
      ) {
        effectiveProviderType = detected.detectedProviderType;
      }
      params.onModelDetected?.({
        model,
        providerType: detected.detectedProviderType,
      });
    } else {
      params.onEvent({
        type: "error",
        message:
          "نام مدل مشخص نیست و شناسایی خودکار موفق نبود. لطفاً ابتدا در بخش «سرورها و اکانت‌ها» دکمه «تست اتصال» را بزنید.",
      });
      return;
    }
  }

  const isOpenAI = effectiveProviderType === "openai-compatible";
  const targetUrl = isOpenAI
    ? `${baseUrl}/v1/chat/completions`
    : `${baseUrl}/api/chat`;
  const enableThinking = Boolean(params.enableThinking);
  const currentImages = (params.currentImages ?? []).filter(
    (img) => Boolean(img.base64) || Boolean(img.dataUrl)
  );
  const hasCurrentImages = currentImages.length > 0;
  const lastUserIndex = (() => {
    for (let i = params.messages.length - 1; i >= 0; i -= 1) {
      if (params.messages[i].role === "user") return i;
    }
    return -1;
  })();

  type OllamaMessage = {
    role: "system" | "user" | "assistant";
    content: string;
    images?: string[];
  };
  type OpenAIContentPart =
    | { type: "text"; text: string }
    | { type: "image_url"; image_url: { url: string } };
  type OpenAIMessage = {
    role: "system" | "user" | "assistant";
    content: string | OpenAIContentPart[];
  };

  const formattedOllamaMessages: OllamaMessage[] = [];
  const formattedOpenAIMessages: OpenAIMessage[] = [];

  if (params.systemPrompt && params.systemPrompt.trim()) {
    const sysText = params.systemPrompt.trim();
    formattedOllamaMessages.push({ role: "system", content: sysText });
    formattedOpenAIMessages.push({ role: "system", content: sysText });
  }

  for (let i = 0; i < params.messages.length; i += 1) {
    const m = params.messages[i];
    const isLatestUserWithImages =
      hasCurrentImages && i === lastUserIndex && m.role === "user";

    if (isLatestUserWithImages) {
      const promptText = m.content.trim() || "این عکس را بررسی و توضیح بده.";
      const base64List = currentImages
        .map((img) => {
          const raw = img.base64 || img.dataUrl;
          const idx = raw.indexOf(",");
          return raw.startsWith("data:") && idx >= 0 ? raw.slice(idx + 1) : raw;
        })
        .filter(Boolean);

      formattedOllamaMessages.push({
        role: "user",
        content: promptText,
        ...(base64List.length > 0 ? { images: base64List } : {}),
      });

      const contentParts: OpenAIContentPart[] = [
        { type: "text", text: promptText },
        ...currentImages
          .filter((img) => Boolean(img.dataUrl))
          .map((img) => ({
            type: "image_url" as const,
            image_url: { url: img.dataUrl },
          })),
      ];
      formattedOpenAIMessages.push({
        role: "user",
        content: contentParts,
      });
    } else {
      formattedOllamaMessages.push({ role: m.role, content: m.content });
      formattedOpenAIMessages.push({ role: m.role, content: m.content });
    }
  }

  const ollamaOptions: Record<string, number> = {};
  if (typeof params.maxOutputTokens === "number" && params.maxOutputTokens > 0) {
    ollamaOptions.num_predict = Math.round(params.maxOutputTokens);
  }
  if (typeof params.modelContextTokens === "number" && params.modelContextTokens > 0) {
    ollamaOptions.num_ctx = Math.round(params.modelContextTokens);
  }
  if (typeof params.temperature === "number") {
    ollamaOptions.temperature = params.temperature;
  }

  // Keep Ollama options clean by default — strong repeat_penalty (>1.12)
  // breaks Persian subwords on models like gemma-4-abliterated and causes
  // random foreign token leakage (e.g. get/set/hoặc/으로).
  const useStreaming = Boolean(params.useStreaming);
  const maxTokensForOpenAI =
    typeof params.maxOutputTokens === "number" && params.maxOutputTokens > 0
      ? Math.round(params.maxOutputTokens)
      : undefined;

  const buildBodyPayload = (overrideOllamaOptions?: Record<string, number>) => {
    const mergedOllamaOptions = overrideOllamaOptions
      ? { ...ollamaOptions, ...overrideOllamaOptions }
      : ollamaOptions;

    return isOpenAI
      ? {
          model,
          messages: formattedOpenAIMessages,
          stream: useStreaming,
          ...(maxTokensForOpenAI !== undefined
            ? { max_tokens: maxTokensForOpenAI }
            : {}),
          ...(typeof params.temperature === "number"
            ? { temperature: params.temperature }
            : {}),
        }
      : {
          model,
          messages: formattedOllamaMessages,
          stream: useStreaming,
          think: enableThinking,
          ...(Object.keys(mergedOllamaOptions).length > 0
            ? { options: mergedOllamaOptions }
            : {}),
        };
  };

  const isWebOrigin =
    typeof window !== "undefined" &&
    (window.location.protocol === "http:" ||
      window.location.protocol === "https:");

  const executeDirectPost = (payload: unknown) =>
    fetch(targetUrl, {
      method: "POST",
      headers: buildEndpointHeaders(targetUrl, true),
      body: JSON.stringify(payload),
      signal: params.signal,
    });

  const executeProxyPost = (payload: unknown) =>
    fetch("/api/external-proxy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: targetUrl,
        method: "POST",
        payload,
      }),
      signal: params.signal,
    });

  const executePost = async (payload: unknown): Promise<Response | null> => {
    // In web preview (not Electron file://), prefer the same-origin Express proxy
    // for image/external POSTs to eliminate slow CORS preflights and Failed to fetch drops.
    if (isWebOrigin) {
      try {
        const proxyRes = await executeProxyPost(payload);
        // Only fall back to direct fetch if this host doesn't mount /api/external-proxy
        if (proxyRes.status !== 404) {
          return proxyRes;
        }
      } catch (proxyError) {
        if (params.signal.aborted) return null;
        try {
          return await executeDirectPost(payload);
        } catch (directError) {
          if (params.signal.aborted) return null;
          const proxyMsg =
            proxyError instanceof Error ? proxyError.message : String(proxyError);
          const directMsg =
            directError instanceof Error
              ? directError.message
              : String(directError);
          params.onEvent({
            type: "error",
            message: `خطای شبکه در اتصال به ${targetUrl}: ${directMsg}\n(پراکسی داخلی: ${proxyMsg})`,
          });
          return null;
        }
      }
    }

    try {
      return await executeDirectPost(payload);
    } catch (directError) {
      if (params.signal.aborted) return null;
      const message =
        directError instanceof Error ? directError.message : String(directError);
      params.onEvent({
        type: "error",
        message: `خطای شبکه در اتصال به ${targetUrl}: ${message}`,
      });
      return null;
    }
  };

  let response = await executePost(buildBodyPayload());
  if (!response) return;

  if (!response.ok) {
    let rawBody = await response.text().catch(() => "");
    const isRepeatLimitError =
      !isOpenAI &&
      response.status === 500 &&
      /token repeat limit/i.test(rawBody);

    // Automatically retry once with a gentle repeat_penalty so Persian stays readable
    if (isRepeatLimitError && !params.signal.aborted) {
      const retryTemp = Math.min(
        0.9,
        Math.max(0.75, (params.temperature ?? 0.7) + 0.1)
      );
      const retryResponse = await executePost(
        buildBodyPayload({
          temperature: retryTemp,
          repeat_penalty: 1.08,
          repeat_last_n: 64,
        })
      );
      if (!retryResponse) return;
      if (retryResponse.ok) {
        response = retryResponse;
      } else {
        rawBody = await retryResponse.text().catch(() => rawBody);
        response = retryResponse;
      }
    }

    if (!response.ok) {
      const snippet = truncateErrorBody(rawBody, 600);
      const repeatHint = /token repeat limit/i.test(rawBody)
        ? "\n\nراهنما: مدل روی سرور Ollama وارد حلقه تکرار توکن شد (در مدل‌های abliterated هنگام تولید فارسی رخ می‌دهد). می‌توانید دما (Temperature) را روی 0.7 تا 0.85 بگذارید یا از مدل غیر-abliterated (مثل نسخه رسمی gemma3/gemma4 یا qwen2.5vl) استفاده کنید."
        : "";
      params.onEvent({
        type: "error",
        message: `HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ""} از ${targetUrl}${snippet ? `\n${snippet}` : ""}${repeatHint}`,
      });
      return;
    }
  }

  const contentType = (response.headers.get("content-type") ?? "").toLowerCase();

  // Fallback for servers that ignore stream: true and return plain JSON
  if (contentType.includes("application/json") && !contentType.includes("ndjson")) {
    const rawText = await response.text().catch(() => "");
    try {
      const json = JSON.parse(rawText) as {
        choices?: Array<{
          message?: { content?: string; reasoning_content?: string };
          text?: string;
        }>;
        message?: { content?: string; thinking?: string };
        response?: string;
        eval_count?: unknown;
        eval_duration?: unknown;
        total_duration?: unknown;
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
      const metrics = !isOpenAI ? extractOllamaMetrics(json) : null;
      if (metrics) {
        params.onEvent({ type: "metrics", metrics });
      }
      const thinking = isOpenAI
        ? (json.choices?.[0]?.message?.reasoning_content ?? "")
        : (json.message?.thinking ?? "");
      if (thinking) {
        params.onEvent({ type: "thinking", text: thinking });
      }
      const text = isOpenAI
        ? (json.choices?.[0]?.message?.content ?? json.choices?.[0]?.text ?? "")
        : (json.message?.content ?? json.response ?? "");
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
          delta?: { content?: string; reasoning_content?: string };
          message?: { content?: string; reasoning_content?: string };
        }>;
        message?: { content?: string; thinking?: string };
        response?: string;
        eval_count?: unknown;
        eval_duration?: unknown;
        total_duration?: unknown;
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

      const thinkingText = isOpenAI
        ? (parsed.choices?.[0]?.delta?.reasoning_content ??
          parsed.choices?.[0]?.message?.reasoning_content ??
          "")
        : (parsed.message?.thinking ?? "");

      if (thinkingText) {
        params.onEvent({ type: "thinking", text: thinkingText });
      }

      const deltaText = isOpenAI
        ? (parsed.choices?.[0]?.delta?.content ??
          parsed.choices?.[0]?.message?.content ??
          "")
        : (parsed.message?.content ?? parsed.response ?? "");

      if (deltaText) {
        params.onEvent({ type: "delta", text: deltaText });
      }

      if (parsed.done === true && !doneEmitted) {
        const metrics = !isOpenAI ? extractOllamaMetrics(parsed) : null;
        if (metrics) {
          params.onEvent({ type: "metrics", metrics });
        }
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
