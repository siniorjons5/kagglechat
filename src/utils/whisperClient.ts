import { STORAGE_KEYS } from "../config/defaults.ts";
import { buildEndpointHeaders, normalizeBaseUrl } from "./endpointClient.ts";

export interface WhisperTranscribeResult {
  text: string;
  duration?: number;
}

export function loadStoredWhisperUrl(): string {
  try {
    return window.localStorage.getItem(STORAGE_KEYS.whisperUrl) ?? "";
  } catch {
    return "";
  }
}

export function saveStoredWhisperUrl(url: string): void {
  try {
    const trimmed = url.trim();
    if (trimmed) {
      window.localStorage.setItem(STORAGE_KEYS.whisperUrl, trimmed);
    } else {
      window.localStorage.removeItem(STORAGE_KEYS.whisperUrl);
    }
  } catch {
    // ignore storage errors
  }
}

/**
 * Resolves the effective Whisper base URL:
 * uses the dedicated Whisper URL if set, otherwise falls back to the active
 * text server's Base URL.
 */
export function resolveWhisperBaseUrl(
  customWhisperUrl: string,
  fallbackServerEndpoint?: string
): string {
  const raw = customWhisperUrl.trim() || (fallbackServerEndpoint ?? "").trim();
  if (!raw) return "";

  let base = normalizeBaseUrl(raw);
  if (base.toLowerCase().endsWith("/transcribe")) {
    base = base.slice(0, -"/transcribe".length).replace(/\/+$/, "");
  }
  return base;
}

/**
 * Sends an audio File as multipart/form-data (field "file") to
 * POST {whisperBaseUrl}/transcribe.
 * Adds ngrok-skip-browser-warning ONLY when the URL contains "ngrok".
 */
export async function transcribeAudioWithWhisper(params: {
  file: File;
  whisperBaseUrl: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}): Promise<WhisperTranscribeResult> {
  const baseUrl = resolveWhisperBaseUrl(params.whisperBaseUrl);
  if (!baseUrl) {
    throw new Error(
      "آدرس سرور Whisper مشخص نیست. لطفاً لینک سرور Whisper را در بخش «تبدیل صوت طولانی» وارد کنید یا یک سرور متنی فعال انتخاب کنید."
    );
  }

  const targetUrl = `${baseUrl}/transcribe`;
  const formData = new FormData();
  formData.append("file", params.file);

  // Never set Content-Type manually for FormData (browser injects boundary).
  // buildEndpointHeaders(url, false) adds ngrok-skip-browser-warning ONLY for ngrok.
  const headers = buildEndpointHeaders(targetUrl, false);

  const controller = new AbortController();
  const timeoutMs = params.timeoutMs ?? 0;
  let timedOut = false;

  const onExternalAbort = () => controller.abort();
  if (params.signal) {
    if (params.signal.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }
    params.signal.addEventListener("abort", onExternalAbort, { once: true });
  }

  const timeoutId =
    timeoutMs > 0
      ? window.setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs)
      : undefined;

  let response: Response;
  try {
    response = await fetch(targetUrl, {
      method: "POST",
      headers,
      body: formData,
      signal: controller.signal,
    });
  } catch (error) {
    if (timeoutId !== undefined) window.clearTimeout(timeoutId);
    if (params.signal) {
      params.signal.removeEventListener("abort", onExternalAbort);
    }
    if (timedOut) {
      throw new Error(
        `درخواست تبدیل صوت به ${targetUrl} بیش از حد طولانی شد و تایم‌اوت خورد.`
      );
    }
    if (error instanceof DOMException && error.name === "AbortError") {
      throw error;
    }
    const msg = error instanceof Error ? error.message : String(error);
    throw new Error(`خطای شبکه در اتصال به ${targetUrl}: ${msg}`);
  } finally {
    if (timeoutId !== undefined) window.clearTimeout(timeoutId);
    if (params.signal) {
      params.signal.removeEventListener("abort", onExternalAbort);
    }
  }

  const rawText = await response.text().catch(() => "");

  if (!response.ok) {
    const snippet = rawText.replace(/\s+/g, " ").trim().slice(0, 500);
    throw new Error(
      `HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ""} از ${targetUrl}${snippet ? `\n${snippet}` : ""}`
    );
  }

  if (!rawText.trim()) {
    throw new Error("پاسخ سرور Whisper خالی است.");
  }

  let data: { text?: unknown; duration?: unknown; error?: unknown };
  try {
    data = JSON.parse(rawText) as {
      text?: unknown;
      duration?: unknown;
      error?: unknown;
    };
  } catch {
    throw new Error(
      `پاسخ سرور Whisper در قالب JSON معتبر نیست:\n${rawText.slice(0, 300)}`
    );
  }

  if (typeof data.error === "string" && data.error.trim()) {
    throw new Error(`خطای سرور Whisper: ${data.error.trim()}`);
  }

  if (typeof data.text !== "string") {
    throw new Error("فیلد text در پاسخ JSON سرور Whisper پیدا نشد.");
  }

  const duration =
    typeof data.duration === "number" && Number.isFinite(data.duration)
      ? data.duration
      : undefined;

  return {
    text: data.text.trim(),
    duration,
  };
}
