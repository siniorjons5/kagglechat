import type {
  ChatAttachment,
  ChatMessage,
  ChatSettings,
  StreamEvent,
} from "../types/chat.ts";
import type { ServerProfile } from "../types/workspace.ts";
import { normalizeBaseUrl, streamExternalChat } from "../utils/endpointClient.ts";
import { buildAttachmentPayload } from "../utils/fileParser.ts";
import {
  enrichResultsWithPageContent,
  extractUrlsFromText,
  fetchKaggleWebSearch,
  fetchPageContent,
  formatSearchResultsForPrompt,
  planSearchQueryWithModel,
  type WebSearchResultItem,
} from "../utils/searchClient.ts";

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
  searchUrl?: string;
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
    let messagesForExternal = prepared.messages;

    const isWebOrigin =
      typeof window !== "undefined" &&
      (window.location.protocol === "http:" ||
        window.location.protocol === "https:");

    if (useWebSearch && prepared.messages.length > 0) {
      let lastUserIdx = -1;
      for (let i = prepared.messages.length - 1; i >= 0; i -= 1) {
        if (prepared.messages[i].role === "user") {
          lastUserIdx = i;
          break;
        }
      }
      const queryText =
        lastUserIdx >= 0 ? prepared.messages[lastUserIdx].content.trim() : "";

      if (queryText) {
        const customSearchUrl = (params.searchUrl ?? "").trim();
        const fallbackBaseUrl = normalizeBaseUrl(params.activeServer.endpoint);
        const effectiveSearchUrl = customSearchUrl || fallbackBaseUrl;
        const directUrls = extractUrlsFromText(queryText).slice(0, 3);

        // Stage 1: Ask the active Ollama/OpenAI model (Gemma 4) to analyze the question
        // and produce clean English + Persian search queries and timelimit ("d" | "w" | "m" | "").
        let plannedQuery = queryText.slice(0, 140);
        let plannedQueryEn = "";
        let plannedQueryFa = plannedQuery;
        let plannedPreferLang: "en" | "fa" = "fa";
        let plannedTimeLimit: "d" | "w" | "m" | "" = "";
        let plannerUsed = false;

        if (effectiveSearchUrl && resolvedModel) {
          params.onEvent({
            type: "web-search-status",
            meta: { status: "ok", phase: "planning" },
          });

          const plan = await planSearchQueryWithModel({
            endpoint: params.activeServer.endpoint,
            providerType: params.activeServer.providerType,
            model: resolvedModel,
            userText: queryText,
            signal: params.signal,
          });
          if (params.signal.aborted) return;

          plannedQuery = plan.query || plannedQuery;
          plannedQueryEn = plan.queryEn;
          plannedQueryFa = plan.queryFa || plannedQuery;
          plannedPreferLang = plan.preferLang;
          plannedTimeLimit = plan.timelimit;
          plannerUsed = plan.plannerUsed;
        }

        if (effectiveSearchUrl) {
          // Build prioritized search attempts so DuckDuckGo never leaves the user with Chinese spam
          const attempts: Array<{
            query: string;
            region: "wt-wt" | "ir-fa";
            timelimit: "d" | "w" | "m" | "";
          }> = [];
          const seenAttempts = new Set<string>();
          const pushAttempt = (
            q: string,
            region: "wt-wt" | "ir-fa",
            tl: "d" | "w" | "m" | ""
          ) => {
            const cleanQ = q.trim();
            if (!cleanQ) return;
            const key = `${region}|${tl}|${cleanQ.toLowerCase()}`;
            if (seenAttempts.has(key)) return;
            seenAttempts.add(key);
            attempts.push({ query: cleanQ, region, timelimit: tl });
          };

          if (plannedPreferLang === "en" && plannedQueryEn) {
            pushAttempt(plannedQueryEn, "wt-wt", plannedTimeLimit);
            if (plannedTimeLimit) pushAttempt(plannedQueryEn, "wt-wt", "");
            if (plannedQueryFa) pushAttempt(plannedQueryFa, "ir-fa", plannedTimeLimit);
          } else {
            pushAttempt(plannedQuery, "ir-fa", plannedTimeLimit);
            if (plannedQueryEn) {
              pushAttempt(plannedQueryEn, "wt-wt", plannedTimeLimit);
              if (plannedTimeLimit) pushAttempt(plannedQueryEn, "wt-wt", "");
            } else if (plannedTimeLimit) {
              pushAttempt(plannedQuery, "ir-fa", "");
            }
          }

          let outcome = {
            ok: false,
            results: [] as WebSearchResultItem[],
            filteredSpamCount: 0,
            error: "نتیجه‌ای یافت نشد.",
          };
          let usedQuery = attempts[0]?.query ?? plannedQuery;
          let usedTimeLimit = attempts[0]?.timelimit ?? plannedTimeLimit;
          let totalFilteredSpam = 0;

          for (const attempt of attempts) {
            usedQuery = attempt.query;
            usedTimeLimit = attempt.timelimit;

            params.onEvent({
              type: "web-search-status",
              meta: {
                status: "ok",
                phase: "searching",
                query: usedQuery,
                timelimit: usedTimeLimit,
                plannerUsed,
              },
            });

            const res = await fetchKaggleWebSearch({
              searchUrl: effectiveSearchUrl,
              query: attempt.query,
              timelimit: attempt.timelimit,
              region: attempt.region,
              maxResults: 5,
              userTextForFilter: queryText,
              signal: params.signal,
            });
            if (params.signal.aborted) return;

            totalFilteredSpam += res.filteredSpamCount ?? 0;

            if (!res.ok) {
              outcome = {
                ok: false,
                results: [],
                filteredSpamCount: totalFilteredSpam,
                error: res.error || "خطا در ارتباط با سرور جستجو.",
              };
              // Stop retrying immediately if the search endpoint itself is down
              break;
            }

            if (res.results.length > 0) {
              outcome = {
                ok: true,
                results: res.results,
                filteredSpamCount: totalFilteredSpam,
                error: "",
              };
              break;
            }

            outcome = {
              ok: true,
              results: [],
              filteredSpamCount: totalFilteredSpam,
              error: "",
            };
          }

          plannedQuery = usedQuery;
          plannedTimeLimit = usedTimeLimit;

          if (outcome.ok) {
            const merged: WebSearchResultItem[] = [];
            const seenUrls = new Set<string>();
            for (const url of directUrls) {
              if (!seenUrls.has(url)) {
                seenUrls.add(url);
                merged.push({ title: url, url, snippet: "" });
              }
            }
            for (const item of outcome.results) {
              if (item.url && seenUrls.has(item.url)) continue;
              if (item.url) seenUrls.add(item.url);
              merged.push(item);
            }

            const targets = merged.slice(0, 5);
            let finalResults = targets;
            let readCount = 0;

            // Stage 2b: Actually open & read the full content of each website in parallel
            if (targets.length > 0) {
              params.onEvent({
                type: "web-search-status",
                meta: {
                  status: "ok",
                  phase: "reading",
                  query: plannedQuery,
                  timelimit: plannedTimeLimit,
                  count: targets.length,
                  plannerUsed,
                  filteredSpamCount: totalFilteredSpam,
                },
              });

              const enriched = await enrichResultsWithPageContent(targets, {
                maxPages: 5,
                maxCharsPerPage: 2800,
                signal: params.signal,
              });
              if (params.signal.aborted) return;
              finalResults = enriched.results;
              readCount = enriched.readCount;
            }

            params.onEvent({
              type: "web-search-status",
              meta: {
                status: "ok",
                query: plannedQuery,
                timelimit: plannedTimeLimit,
                count: finalResults.length,
                readCount,
                plannerUsed,
                filteredSpamCount: totalFilteredSpam,
              },
            });

            const validSources = finalResults
              .filter((item) => Boolean(item.url))
              .map((item) => ({ url: item.url, title: item.title }));
            if (validSources.length > 0) {
              params.onEvent({ type: "sources", sources: validSources });
            }

            // Stage 3: Feed extracted website text to the model for grounded answering
            if (finalResults.length > 0 && lastUserIdx >= 0) {
              const searchBlock = formatSearchResultsForPrompt(finalResults);
              const enrichedPrompt = `${searchBlock}\n\n[پرسش کاربر]\n${prepared.messages[lastUserIdx].content}`;
              messagesForExternal = prepared.messages.map((msg, idx) =>
                idx === lastUserIdx ? { ...msg, content: enrichedPrompt } : msg
              );
            } else if (lastUserIdx >= 0) {
              const spamNote =
                totalFilteredSpam > 0
                  ? ` (${totalFilteredSpam} نتیجه بی‌ربط فیلتر شد)`
                  : "";
              const enrichedPrompt = `[نتایج زنده جستجوی وب: هیچ نتیجه مرتبطی برای «${plannedQuery}» پیدا نشد${spamNote}. اگر پرسش درباره اطلاعات لحظه‌ای اینترنت است، صادقانه بگو نتیجه مرتبطی از سرور جستجو دریافت نشد و چیزی از خودت نساز.]\n\n${prepared.messages[lastUserIdx].content}`;
              messagesForExternal = prepared.messages.map((msg, idx) =>
                idx === lastUserIdx ? { ...msg, content: enrichedPrompt } : msg
              );
            }
          } else if (directUrls.length > 0) {
            params.onEvent({
              type: "web-search-status",
              meta: {
                status: "ok",
                phase: "reading",
                count: directUrls.length,
              },
            });
            const directPages = await Promise.all(
              directUrls.map(async (url) => {
                const page = await fetchPageContent({
                  url,
                  maxChars: 4000,
                  signal: params.signal,
                });
                return {
                  title: page.title || url,
                  url,
                  snippet: "",
                  fullText: page.ok ? page.text : undefined,
                  readOk: page.ok,
                  readError: page.error,
                } satisfies WebSearchResultItem;
              })
            );
            if (params.signal.aborted) return;
            const readCount = directPages.filter((p) => p.readOk && p.fullText).length;
            if (readCount > 0 && lastUserIdx >= 0) {
              params.onEvent({
                type: "web-search-status",
                meta: { status: "ok", count: directPages.length, readCount },
              });
              params.onEvent({
                type: "sources",
                sources: directPages.map((p) => ({ url: p.url, title: p.title })),
              });
              const searchBlock = formatSearchResultsForPrompt(directPages);
              const enrichedPrompt = `${searchBlock}\n\n[پرسش کاربر]\n${prepared.messages[lastUserIdx].content}`;
              messagesForExternal = prepared.messages.map((msg, idx) =>
                idx === lastUserIdx ? { ...msg, content: enrichedPrompt } : msg
              );
            } else {
              params.onEvent({
                type: "web-search-status",
                meta: {
                  status: "error",
                  query: plannedQuery,
                  timelimit: plannedTimeLimit,
                  error: outcome.error || "خطا در ارتباط با سرور جستجو.",
                },
              });
            }
          } else if (!customSearchUrl && isWebOrigin) {
            // Optional fallback if user didn't configure a separate Search URL and main server lacks /search
            try {
              const searchRes = await fetch("/api/web-search", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ query: plannedQuery }),
                signal: params.signal,
              });
              if (searchRes.ok) {
                const searchJson = (await searchRes.json()) as {
                  summary?: string;
                  sources?: Array<{ url: string; title?: string }>;
                };
                const summary =
                  typeof searchJson.summary === "string"
                    ? searchJson.summary.trim()
                    : "";
                const sources = Array.isArray(searchJson.sources)
                  ? searchJson.sources
                  : [];

                params.onEvent({
                  type: "web-search-status",
                  meta: {
                    status: "ok",
                    query: plannedQuery,
                    timelimit: plannedTimeLimit,
                    count: sources.length,
                  },
                });
                if (sources.length > 0) {
                  params.onEvent({ type: "sources", sources });
                }

                if (summary && lastUserIdx >= 0) {
                  const sourceLines =
                    sources.length > 0
                      ? `\nمنابع:\n${sources
                          .map((s) => `- ${s.title || s.url}: ${s.url}`)
                          .join("\n")}`
                      : "";
                  const enriched = `[نتایج زنده جستجوی وب]\n${summary}${sourceLines}\n\nدستورالعمل مهم: فقط بر اساس نتایج بالا به پرسش کاربر به فارسی روان پاسخ بده.\n\n[پرسش کاربر]\n${prepared.messages[lastUserIdx].content}`;
                  messagesForExternal = prepared.messages.map((msg, idx) =>
                    idx === lastUserIdx ? { ...msg, content: enriched } : msg
                  );
                }
              } else {
                params.onEvent({
                  type: "web-search-status",
                  meta: {
                    status: "error",
                    query: plannedQuery,
                    timelimit: plannedTimeLimit,
                    error: outcome.error || "سرور جستجو (/search) در دسترس نیست.",
                  },
                });
              }
            } catch {
              if (params.signal.aborted) return;
              params.onEvent({
                type: "web-search-status",
                meta: {
                  status: "error",
                  query: plannedQuery,
                  timelimit: plannedTimeLimit,
                  error: outcome.error || "خطا در ارتباط با سرور جستجو.",
                },
              });
            }
          } else {
            params.onEvent({
              type: "web-search-status",
              meta: {
                status: "error",
                query: plannedQuery,
                timelimit: plannedTimeLimit,
                error: outcome.error || "خطا در ارتباط با سرور جستجو.",
              },
            });
            if (lastUserIdx >= 0) {
              const enrichedPrompt = `[وضعیت جستجوی وب: خطا در دریافت نتایج جستجو (${outcome.error || "نامشخص"}). اگر سوال به اطلاعات لحظه‌ای وب نیاز دارد، صادقانه اعلام کن جستجو ناموفق بود.]\n\n${prepared.messages[lastUserIdx].content}`;
              messagesForExternal = prepared.messages.map((msg, idx) =>
                idx === lastUserIdx ? { ...msg, content: enrichedPrompt } : msg
              );
            }
          }
        } else {
          params.onEvent({
            type: "web-search-status",
            meta: {
              status: "error",
              error:
                "آدرس سرور جستجو (Search URL) تنظیم نشده است. آن را در بخش «سرورها و اکانت‌ها» وارد کنید.",
            },
          });
        }
      }
    }

    await streamExternalChat({
      endpoint: params.activeServer.endpoint,
      providerType: params.activeServer.providerType,
      model: resolvedModel,
      messages: messagesForExternal,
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
