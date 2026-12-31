import { STORAGE_KEYS } from "../config/defaults.ts";
import type { SearchTimeLimit } from "../types/chat.ts";
import type { ServerProviderType } from "../types/workspace.ts";
import { buildEndpointHeaders, normalizeBaseUrl } from "./endpointClient.ts";
import { extractReadableText } from "./htmlExtractor.ts";
import { getCurrentDateStrings } from "./promptBuilder.ts";

export interface WebSearchResultItem {
  title: string;
  url: string;
  snippet: string;
  fullText?: string;
  readOk?: boolean;
  readError?: string;
}

export interface WebSearchOutcome {
  ok: boolean;
  results: WebSearchResultItem[];
  filteredSpamCount?: number;
  error?: string;
}

export interface PlannedSearchQuery {
  query: string;
  queryEn: string;
  queryFa: string;
  preferLang: "en" | "fa";
  timelimit: SearchTimeLimit;
  plannerUsed: boolean;
}

const CJK_REGEX = /[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g;

export function hasCjkChars(text: string): boolean {
  return /[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(text);
}

function countCjkChars(text: string): number {
  const matches = text.match(CJK_REGEX);
  return matches ? matches.length : 0;
}

/**
 * Removes obvious off-topic CJK (Chinese/Japanese/Korean) spam that DuckDuckGo
 * occasionally returns for Persian queries (e.g. 芒果TV / 维基百科).
 * Leaves results untouched if the user's own question contains CJK text.
 */
export function filterRelevantResults(
  results: WebSearchResultItem[],
  userText: string
): { clean: WebSearchResultItem[]; removedCount: number } {
  if (hasCjkChars(userText)) {
    return { clean: results, removedCount: 0 };
  }

  const clean: WebSearchResultItem[] = [];
  let removedCount = 0;

  for (const item of results) {
    const sample = `${item.title} ${item.snippet}`;
    const cjkCount = countCjkChars(sample);
    if (cjkCount >= 2 || countCjkChars(item.title) >= 1) {
      removedCount += 1;
      continue;
    }
    clean.push(item);
  }

  return { clean, removedCount };
}

/**
 * Cleans up informal Persian questions for fallback search if the model planner
 * fails or times out (fixes common missing-hamza typos & strips question words).
 */
export function normalizeFallbackQuery(raw: string): string {
  const withoutUrls = raw.replace(/https?:\/\/[^\s]+/gi, " ");
  return withoutUrls
    .replace(/[؟?!.,;:«»"'()]/g, " ")
    .replace(/\b(آیا|ایا|لطفا|لطفاً|بگو|میشه|برام|چرا|چطور|چیست|چیه)\b/g, " ")
    .replace(/\bامریکا\b/g, "آمریکا")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 140);
}

export function loadStoredSearchUrl(): string {
  try {
    return window.localStorage.getItem(STORAGE_KEYS.searchUrl) ?? "";
  } catch {
    return "";
  }
}

export function saveStoredSearchUrl(url: string): void {
  try {
    const trimmed = url.trim();
    if (trimmed) {
      window.localStorage.setItem(STORAGE_KEYS.searchUrl, trimmed);
    } else {
      window.localStorage.removeItem(STORAGE_KEYS.searchUrl);
    }
  } catch {
    // ignore storage errors
  }
}

/**
 * Normalizes a Search server base URL (strips trailing slash and /search path
 * if the user accidentally pasted the full endpoint).
 */
export function resolveSearchBaseUrl(rawSearchUrl: string): string {
  let base = normalizeBaseUrl(rawSearchUrl);
  if (!base) return "";
  if (base.toLowerCase().endsWith("/search")) {
    base = base.slice(0, -"/search".length).replace(/\/+$/, "");
  }
  return base;
}

export function extractUrlsFromText(text: string): string[] {
  const matches = text.match(/https?:\/\/[^\s<>()"'»«]+/gi) ?? [];
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const raw of matches) {
    const trimmed = raw.replace(/[.,;:!?،؛؟]+$/, "");
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") continue;
      if (!seen.has(parsed.href)) {
        seen.add(parsed.href);
        cleaned.push(parsed.href);
      }
    } catch {
      // ignore invalid URL
    }
  }
  return cleaned;
}

function normalizeTimeLimit(raw: unknown): SearchTimeLimit {
  if (typeof raw !== "string") return "";
  const v = raw.trim().toLowerCase();
  if (v === "d" || v === "day" || v === "today") return "d";
  if (v === "w" || v === "week") return "w";
  if (v === "m" || v === "month") return "m";
  return "";
}

function parsePlannerJson(
  rawContent: string,
  fallbackFa: string
): PlannedSearchQuery {
  const fallback: PlannedSearchQuery = {
    query: fallbackFa,
    queryEn: "",
    queryFa: fallbackFa,
    preferLang: "fa",
    timelimit: "",
    plannerUsed: false,
  };
  if (!rawContent || !rawContent.trim()) return fallback;

  const stripped = rawContent
    .replace(/```(?:json)?/gi, "")
    .replace(/```/g, "")
    .trim();
  const objMatch = stripped.match(/\{[\s\S]*\}/);
  const candidate = objMatch ? objMatch[0] : stripped;

  try {
    const parsed = JSON.parse(candidate) as {
      query?: unknown;
      query_en?: unknown;
      query_fa?: unknown;
      prefer_lang?: unknown;
      timelimit?: unknown;
    };

    const queryEn =
      typeof parsed.query_en === "string" && parsed.query_en.trim()
        ? parsed.query_en.trim().slice(0, 140)
        : "";
    const queryFa =
      typeof parsed.query_fa === "string" && parsed.query_fa.trim()
        ? parsed.query_fa.trim().slice(0, 140)
        : typeof parsed.query === "string" && parsed.query.trim()
          ? parsed.query.trim().slice(0, 140)
          : fallbackFa;
    const singleQuery =
      typeof parsed.query === "string" && parsed.query.trim()
        ? parsed.query.trim().slice(0, 140)
        : "";

    const rawPrefer =
      typeof parsed.prefer_lang === "string"
        ? parsed.prefer_lang.trim().toLowerCase()
        : "";
    const preferLang: "en" | "fa" =
      rawPrefer === "fa"
        ? "fa"
        : rawPrefer === "en" && queryEn
          ? "en"
          : queryEn
            ? "en"
            : "fa";

    const chosenQuery =
      preferLang === "en" && queryEn
        ? queryEn
        : singleQuery || queryFa || queryEn || fallbackFa;

    const timelimit = normalizeTimeLimit(parsed.timelimit);

    // Reject accidental Chinese text produced by a quirky model
    const safeEn = hasCjkChars(queryEn) ? "" : queryEn;
    const safeFa = hasCjkChars(queryFa) ? fallbackFa : queryFa;
    const safeChosen = hasCjkChars(chosenQuery)
      ? safeEn || safeFa || fallbackFa
      : chosenQuery;

    return {
      query: safeChosen,
      queryEn: safeEn,
      queryFa: safeFa,
      preferLang: safeEn && preferLang === "en" ? "en" : "fa",
      timelimit,
      plannerUsed: Boolean(safeEn || singleQuery || (safeFa && safeFa !== fallbackFa)),
    };
  } catch {
    return fallback;
  }
}

/**
 * Extracts assistant text from either a standard JSON response or accidental NDJSON.
 */
function extractModelText(rawBody: string, isOpenAI: boolean): string {
  const tryParse = (text: string): string => {
    const json = JSON.parse(text) as {
      choices?: Array<{ message?: { content?: string }; text?: string }>;
      message?: { content?: string };
      response?: string;
    };
    return isOpenAI
      ? (json.choices?.[0]?.message?.content ?? json.choices?.[0]?.text ?? "")
      : (json.message?.content ?? json.response ?? "");
  };

  try {
    return tryParse(rawBody);
  } catch {
    // Fallback for NDJSON lines
    let combined = "";
    for (const line of rawBody.split(/\r?\n/)) {
      const trimmed = line.trim().replace(/^data:\s*/, "");
      if (!trimmed || trimmed === "[DONE]") continue;
      try {
        combined += tryParse(trimmed);
      } catch {
        // ignore partial line
      }
    }
    return combined;
  }
}

/**
 * Stage 1 of Deep Web Search:
 * Sends a fast `stream: false` request to the active Ollama/OpenAI model
 * with exact current Shamsi & Gregorian dates so the model itself chooses
 * clean English & Persian search queries + appropriate timelimit ("d" | "w" | "m" | "").
 * Note: Intentionally omits `format: "json"` because some abliterated Gemma 4
 * builds return empty output when `format: "json"` is combined with `think: false`.
 */
export async function planSearchQueryWithModel(params: {
  endpoint: string;
  providerType: ServerProviderType;
  model: string;
  userText: string;
  signal?: AbortSignal;
}): Promise<PlannedSearchQuery> {
  const cleanUserText = params.userText.trim();
  const fallbackFa = normalizeFallbackQuery(cleanUserText) || cleanUserText.slice(0, 140);
  const fallback: PlannedSearchQuery = {
    query: fallbackFa,
    queryEn: "",
    queryFa: fallbackFa,
    preferLang: "fa",
    timelimit: "",
    plannerUsed: false,
  };

  const baseUrl = normalizeBaseUrl(params.endpoint);
  const model = params.model.trim();
  if (!baseUrl || !model || !cleanUserText) {
    return fallback;
  }

  const isOpenAI = params.providerType === "openai-compatible";
  const targetUrl = isOpenAI
    ? `${baseUrl}/v1/chat/completions`
    : `${baseUrl}/api/chat`;

  const { shamsi, gregorian } = getCurrentDateStrings();
  const systemPrompt = [
    "You are a web search query planner. Reply with ONLY one JSON object, nothing else.",
    `Current date (Gregorian): ${gregorian}`,
    `Current date (Persian/Shamsi): ${shamsi}`,
    "",
    'Output format: {"query_en":"...","query_fa":"...","prefer_lang":"en","timelimit":"w"}',
    "",
    "Rules:",
    "- query_en: 3 to 7 crisp English search keywords for DuckDuckGo (ALWAYS provide this for world news, politics, tech, science, crypto, sports, movies, or general facts — English gives vastly better results than Persian!).",
    "- query_fa: 3 to 7 clean, correctly spelled Persian keywords (optional fallback or for Iran-only local topics like dollar/gold price in Tehran or Iranian laws).",
    '- prefer_lang: "fa" ONLY for Iran-specific local topics; otherwise "en".',
    '- timelimit: "d" (today/yesterday/breaking/live price), "w" (recent days/this week), "m" (this month), or "" (timeless/historical/educational).',
    "- Never output markdown fences, explanations, or any word outside the JSON object.",
    "",
    'Example 1: User asks "ایا امریکا به کوبا حمله کرده" -> {"query_en":"US attack Cuba latest news","query_fa":"حمله آمریکا به کوبا اخبار","prefer_lang":"en","timelimit":"w"}',
    'Example 2: User asks "قیمت امروز سکه چنده" -> {"query_en":"Iran coin gold price today","query_fa":"قیمت سکه امروز تهران","prefer_lang":"fa","timelimit":"d"}',
  ].join("\n");

  const payload = isOpenAI
    ? {
        model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: cleanUserText.slice(0, 500) },
        ],
        stream: false,
        temperature: 0,
        max_tokens: 180,
      }
    : {
        model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: cleanUserText.slice(0, 500) },
        ],
        stream: false,
        think: false,
        options: {
          temperature: 0,
          num_predict: 180,
        },
      };

  const isWebOrigin =
    typeof window !== "undefined" &&
    (window.location.protocol === "http:" ||
      window.location.protocol === "https:");

  const linked = createLinkedTimeoutSignal(params.signal, 25000);
  try {
    let response: Response;
    if (isWebOrigin) {
      try {
        const proxyRes = await fetch("/api/external-proxy", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            url: targetUrl,
            method: "POST",
            payload,
          }),
          signal: linked.signal,
        });
        response =
          proxyRes.status !== 404
            ? proxyRes
            : await fetch(targetUrl, {
                method: "POST",
                headers: buildEndpointHeaders(targetUrl, true),
                body: JSON.stringify(payload),
                signal: linked.signal,
              });
      } catch {
        if (params.signal?.aborted) return fallback;
        response = await fetch(targetUrl, {
          method: "POST",
          headers: buildEndpointHeaders(targetUrl, true),
          body: JSON.stringify(payload),
          signal: linked.signal,
        });
      }
    } else {
      response = await fetch(targetUrl, {
        method: "POST",
        headers: buildEndpointHeaders(targetUrl, true),
        body: JSON.stringify(payload),
        signal: linked.signal,
      });
    }

    if (!response.ok) return fallback;
    const rawBody = await response.text().catch(() => "");
    if (!rawBody) return fallback;

    const rawContent = extractModelText(rawBody, isOpenAI);
    return parsePlannerJson(rawContent, fallbackFa);
  } catch {
    return fallback;
  } finally {
    linked.cleanup();
  }
}

function parseResultsJson(raw: unknown): WebSearchResultItem[] {
  const list: unknown[] = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object"
      ? Array.isArray((raw as { results?: unknown }).results)
        ? (raw as { results: unknown[] }).results
        : Array.isArray((raw as { data?: unknown }).data)
          ? (raw as { data: unknown[] }).data
          : []
      : [];

  const parsed: WebSearchResultItem[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const title =
      typeof obj.title === "string"
        ? obj.title.trim()
        : typeof obj.name === "string"
          ? obj.name.trim()
          : "";
    const url =
      typeof obj.url === "string"
        ? obj.url.trim()
        : typeof obj.href === "string"
          ? obj.href.trim()
          : typeof obj.link === "string"
            ? obj.link.trim()
            : "";
    const snippet =
      typeof obj.snippet === "string"
        ? obj.snippet.trim()
        : typeof obj.body === "string"
          ? obj.body.trim()
          : typeof obj.description === "string"
            ? obj.description.trim()
            : "";

    const rawFullText =
      typeof obj.full_text === "string"
        ? obj.full_text.trim()
        : typeof obj.page_text === "string"
          ? obj.page_text.trim()
          : typeof obj.content === "string"
            ? obj.content.trim()
            : typeof obj.markdown === "string"
              ? obj.markdown.trim()
              : "";

    if (!title && !url && !snippet && !rawFullText) continue;
    const safeUrl = /^https?:\/\//i.test(url) ? url : "";
    const hasRichContent = rawFullText.length >= 220;

    parsed.push({
      title: title || safeUrl || "نتیجه وب",
      url: safeUrl,
      snippet: snippet || (rawFullText ? rawFullText.slice(0, 260) : ""),
      fullText: hasRichContent ? rawFullText.slice(0, 3500) : undefined,
      readOk: hasRichContent ? true : undefined,
    });
  }
  return parsed;
}

/**
 * Calls GET {searchBaseUrl}/search?q={encodedQuery}&max_results={maxResults}[&timelimit=...][&region=...].
 * Uses ngrok-skip-browser-warning ONLY for ngrok URLs (never for trycloudflare.com).
 * In web origins (http/https), uses same-origin /api/external-proxy first.
 */
export async function fetchKaggleWebSearch(params: {
  searchUrl: string;
  query: string;
  timelimit?: SearchTimeLimit;
  region?: "wt-wt" | "us-en" | "ir-fa";
  maxResults?: number;
  userTextForFilter?: string;
  signal?: AbortSignal;
}): Promise<WebSearchOutcome> {
  const baseUrl = resolveSearchBaseUrl(params.searchUrl);
  if (!baseUrl) {
    return {
      ok: false,
      results: [],
      error: "آدرس سرور جستجو (Search URL) تنظیم نشده است.",
    };
  }

  const trimmedQuery = params.query.trim();
  if (!trimmedQuery) {
    return { ok: true, results: [] };
  }

  const maxResults = params.maxResults ?? 5;
  const tlParam =
    params.timelimit && ["d", "w", "m"].includes(params.timelimit)
      ? `&timelimit=${encodeURIComponent(params.timelimit)}`
      : "";
  const regionParam = params.region
    ? `&region=${encodeURIComponent(params.region)}`
    : "";
  const targetUrl = `${baseUrl}/search?q=${encodeURIComponent(trimmedQuery)}&max_results=${maxResults}${tlParam}${regionParam}`;

  const isWebOrigin =
    typeof window !== "undefined" &&
    (window.location.protocol === "http:" ||
      window.location.protocol === "https:");

  const executeDirectGet = () =>
    fetch(targetUrl, {
      method: "GET",
      headers: buildEndpointHeaders(targetUrl, false),
      signal: params.signal,
    });

  const executeProxyGet = () =>
    fetch("/api/external-proxy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: targetUrl,
        method: "GET",
      }),
      signal: params.signal,
    });

  let response: Response;
  try {
    if (isWebOrigin) {
      try {
        const proxyRes = await executeProxyGet();
        response = proxyRes.status !== 404 ? proxyRes : await executeDirectGet();
      } catch {
        if (params.signal?.aborted) {
          return { ok: false, results: [], error: "جستجو لغو شد." };
        }
        response = await executeDirectGet();
      }
    } else {
      response = await executeDirectGet();
    }
  } catch (error) {
    if (params.signal?.aborted) {
      return { ok: false, results: [], error: "جستجو لغو شد." };
    }
    const msg = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      results: [],
      error: `خطای شبکه در اتصال به سرور جستجو: ${msg}`,
    };
  }

  const rawText = await response.text().catch(() => "");
  if (!response.ok) {
    const snippet = rawText.replace(/\s+/g, " ").trim().slice(0, 200);
    return {
      ok: false,
      results: [],
      error: `خطای سرور جستجو (HTTP ${response.status})${snippet ? `: ${snippet}` : ""}`,
    };
  }

  let parsedJson: unknown;
  try {
    parsedJson = rawText ? JSON.parse(rawText) : {};
  } catch {
    return {
      ok: false,
      results: [],
      error: "پاسخ سرور جستجو در قالب JSON معتبر نیست.",
    };
  }

  if (
    parsedJson &&
    typeof parsedJson === "object" &&
    typeof (parsedJson as { error?: unknown }).error === "string" &&
    (parsedJson as { error: string }).error.trim()
  ) {
    return {
      ok: false,
      results: [],
      error: (parsedJson as { error: string }).error.trim(),
    };
  }

  const rawResults = parseResultsJson(parsedJson);
  const { clean, removedCount } = params.userTextForFilter
    ? filterRelevantResults(rawResults, params.userTextForFilter)
    : { clean: rawResults, removedCount: 0 };

  return {
    ok: true,
    results: clean.slice(0, maxResults),
    filteredSpamCount: removedCount,
  };
}

function createLinkedTimeoutSignal(
  parentSignal: AbortSignal | undefined,
  timeoutMs: number
): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);
  const onParentAbort = () => controller.abort();
  if (parentSignal) {
    if (parentSignal.aborted) {
      controller.abort();
    } else {
      parentSignal.addEventListener("abort", onParentAbort, { once: true });
    }
  }
  return {
    signal: controller.signal,
    cleanup: () => {
      window.clearTimeout(timeoutId);
      parentSignal?.removeEventListener("abort", onParentAbort);
    },
  };
}

/**
 * Actually opens a webpage URL and extracts clean readable main text.
 * Uses /api/fetch-page on web origins (avoids CORS + enforces URL/DNS checks)
 * and direct fetch in standalone Electron (.exe) where webSecurity is disabled.
 */
export async function fetchPageContent(params: {
  url: string;
  maxChars?: number;
  signal?: AbortSignal;
}): Promise<{ ok: boolean; title?: string; text?: string; error?: string }> {
  const maxChars = params.maxChars ?? 3000;
  if (!/^https?:\/\//i.test(params.url)) {
    return { ok: false, error: "آدرس نامعتبر است." };
  }

  const isWebOrigin =
    typeof window !== "undefined" &&
    (window.location.protocol === "http:" ||
      window.location.protocol === "https:");

  const linked = createLinkedTimeoutSignal(params.signal, 8000);
  try {
    if (isWebOrigin) {
      const res = await fetch("/api/fetch-page", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: params.url, maxChars }),
        signal: linked.signal,
      });
      if (res.status !== 404) {
        const json = (await res.json().catch(() => null)) as {
          ok?: boolean;
          title?: string;
          text?: string;
          error?: string;
        } | null;
        if (json && json.ok && typeof json.text === "string" && json.text.trim()) {
          return {
            ok: true,
            title: json.title,
            text: json.text.trim(),
          };
        }
        return {
          ok: false,
          error: json?.error || `HTTP ${res.status}`,
        };
      }
    }

    const directRes = await fetch(params.url, {
      method: "GET",
      headers: {
        Accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5",
      },
      signal: linked.signal,
    });

    if (!directRes.ok) {
      return { ok: false, error: `HTTP ${directRes.status}` };
    }

    const contentType = (directRes.headers.get("content-type") || "").toLowerCase();
    if (
      contentType &&
      !contentType.includes("text/html") &&
      !contentType.includes("application/xhtml") &&
      !contentType.includes("text/plain") &&
      !contentType.includes("text/markdown")
    ) {
      return { ok: false, error: "محتوای صفحه متنی نیست." };
    }

    const rawBody = (await directRes.text()).slice(0, 1_500_000);
    const extracted = extractReadableText(rawBody, contentType, maxChars);
    if (!extracted.text || extracted.text.length < 40) {
      return { ok: false, error: "متن قابل‌خواندنی یافت نشد." };
    }

    return {
      ok: true,
      title: extracted.title,
      text: extracted.text,
    };
  } catch (error) {
    if (params.signal?.aborted) {
      return { ok: false, error: "لغو شد." };
    }
    return {
      ok: false,
      error: error instanceof Error ? error.message : "خطا در باز کردن صفحه.",
    };
  } finally {
    linked.cleanup();
  }
}

/**
 * Visits search result websites in parallel and reads their real page content.
 * Keeps items that already have rich fullText from the search server without re-fetching.
 */
export async function enrichResultsWithPageContent(
  results: WebSearchResultItem[],
  options?: {
    maxPages?: number;
    maxCharsPerPage?: number;
    signal?: AbortSignal;
  }
): Promise<{ results: WebSearchResultItem[]; readCount: number }> {
  const maxPages = options?.maxPages ?? 5;
  const maxCharsPerPage = options?.maxCharsPerPage ?? 2800;

  const enriched = await Promise.all(
    results.map(async (item, index) => {
      if (item.fullText && item.readOk) {
        return item;
      }
      if (!item.url || index >= maxPages) {
        return item;
      }
      if (options?.signal?.aborted) {
        return item;
      }

      const page = await fetchPageContent({
        url: item.url,
        maxChars: maxCharsPerPage,
        signal: options?.signal,
      });

      if (page.ok && page.text) {
        return {
          ...item,
          title: item.title || page.title || item.url,
          fullText: page.text,
          readOk: true,
        };
      }

      return {
        ...item,
        readOk: false,
        readError: page.error,
      };
    })
  );

  const readCount = enriched.filter((item) => item.readOk && item.fullText).length;
  return { results: enriched, readCount };
}

export function formatSearchResultsForPrompt(
  results: WebSearchResultItem[],
  totalCharBudget = 13500
): string {
  let usedChars = 0;
  const blocks: string[] = [];

  for (let idx = 0; idx < results.length; idx += 1) {
    const item = results[idx];
    const headerLines = [`${idx + 1}. عنوان: ${item.title}`];
    if (item.url) headerLines.push(`   لینک: ${item.url}`);

    const remaining = Math.max(400, totalCharBudget - usedChars);
    if (item.fullText && item.readOk) {
      const text =
        item.fullText.length > remaining
          ? `${item.fullText.slice(0, remaining).trimEnd()}…`
          : item.fullText;
      headerLines.push(`   متن خوانده‌شده از داخل سایت:\n${text}`);
      usedChars += text.length;
    } else if (item.snippet) {
      const snip =
        item.snippet.length > remaining
          ? `${item.snippet.slice(0, remaining).trimEnd()}…`
          : item.snippet;
      headerLines.push(`   خلاصه موتور جستجو (متن کامل صفحه قابل دسترسی نبود): ${snip}`);
      usedChars += snip.length;
    }

    blocks.push(headerLines.join("\n"));
    if (usedChars >= totalCharBudget) break;
  }

  return [
    "[محتوای زنده خوانده‌شده از وب‌سایت‌ها]",
    ...blocks,
    "",
    "دستورالعمل مهم: این متن‌ها مستقیماً از داخل وب‌سایت‌های بالا خوانده شده‌اند. فقط بر اساس همین محتوا به زبان فارسی روان، دقیق و مستند پاسخ بده و در صورت وجود عدد، تاریخ یا نام مهم آن‌ها را دقیق ذکر کن. اگر اطلاعات کافی در متن صفحات وجود ندارد، صادقانه اعلام کن و چیزی از خودت نساز. هیچ کلمه انگلیسی بی‌ربط مثل get وسط جملات فارسی ننویس.",
  ].join("\n");
}
