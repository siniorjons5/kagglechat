import "dotenv/config";
import dns from "dns/promises";
import express from "express";
import fs from "fs";
import net from "net";
import path from "path";
import { fileURLToPath } from "url";
import { createServer as createViteServer } from "vite";
import { DEFAULT_GEMINI_MODEL, SERVER_PORT } from "./server/config.ts";
import { getGeminiClient } from "./server/gemini.ts";
import { enhanceImagePrompt } from "./server/promptEnhancer.ts";
import { formatGeminiErrorMessage } from "./server/providers/geminiProvider.ts";
import { getProvider, resetAllProviderSessions } from "./server/providers/index.ts";
import type { IncomingMessage } from "./server/providers/types.ts";
import { testServerConnection } from "./server/serverTester.ts";
import { extractReadableText } from "./src/utils/htmlExtractor.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "30mb" }));

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  app.post("/api/chat/reset", (req, res) => {
    const sessionId =
      typeof req.body?.sessionId === "string" ? req.body.sessionId.trim() : "";
    if (sessionId) {
      resetAllProviderSessions(sessionId);
    }
    res.json({ ok: true });
  });

  app.post("/api/servers/test", async (req, res) => {
    const body = req.body ?? {};
    const providerType =
      typeof body.providerType === "string" ? body.providerType.trim() : "ollama";
    const endpoint =
      typeof body.endpoint === "string" ? body.endpoint.trim() : "";
    const category = body.category === "image" ? "image" : "text";

    try {
      const result = await testServerConnection({
        providerType,
        endpoint,
        category,
      });
      res.json(result);
    } catch (error) {
      res.status(500).json({
        ok: false,
        latencyMs: 0,
        message: error instanceof Error ? error.message : "خطا در تست اتصال سرور.",
      });
    }
  });

  app.post("/api/prompt/enhance", async (req, res) => {
    const body = req.body ?? {};
    const subject =
      typeof body.subject === "string" ? body.subject.trim() : "";
    if (!subject) {
      res.status(400).json({ error: "لطفاً موضوع یا ایده تصویر را وارد کنید." });
      return;
    }

    try {
      const result = await enhanceImagePrompt({
        subject,
        style: typeof body.style === "string" ? body.style : undefined,
        aspectRatio:
          typeof body.aspectRatio === "string" ? body.aspectRatio : undefined,
        lighting: typeof body.lighting === "string" ? body.lighting : undefined,
        quality: typeof body.quality === "string" ? body.quality : undefined,
      });
      res.json(result);
    } catch (error) {
      res.status(500).json({ error: formatGeminiErrorMessage(error) });
    }
  });

  const isPrivateIp = (ip: string): boolean => {
    const normalized = ip.toLowerCase();
    if (net.isIPv4(normalized)) {
      const parts = normalized.split(".").map((n) => Number.parseInt(n, 10));
      if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
      const [a, b] = parts;
      return (
        a === 0 ||
        a === 10 ||
        a === 127 ||
        (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 168) ||
        (a === 100 && b >= 64 && b <= 127)
      );
    }
    if (net.isIPv6(normalized)) {
      if (normalized === "::" || normalized === "::1") return true;
      if (normalized.startsWith("fe80:") || normalized.startsWith("fc") || normalized.startsWith("fd")) {
        return true;
      }
      const v4Mapped = normalized.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
      if (v4Mapped) {
        return isPrivateIp(v4Mapped[1]);
      }
    }
    return false;
  };

  const isSafeExternalUrl = (rawUrl: string): URL | null => {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        return null;
      }
      const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
      if (
        !host ||
        host === "localhost" ||
        host.endsWith(".localhost") ||
        host === "metadata.google.internal" ||
        host.endsWith(".internal") ||
        isPrivateIp(host)
      ) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  };

  const verifySafeExternalHost = async (rawUrl: string): Promise<URL | null> => {
    const parsed = isSafeExternalUrl(rawUrl);
    if (!parsed) return null;
    const host = parsed.hostname.replace(/^\[|\]$/g, "");
    if (net.isIP(host)) {
      return isPrivateIp(host) ? null : parsed;
    }
    try {
      const records = await dns.lookup(host, { all: true, verbatim: true });
      if (!records.length) return null;
      for (const rec of records) {
        if (isPrivateIp(rec.address)) {
          return null;
        }
      }
      return parsed;
    } catch {
      return null;
    }
  };

  const readBodyWithLimit = async (
    response: Response,
    maxBytes: number
  ): Promise<string> => {
    if (!response.body) {
      const txt = await response.text().catch(() => "");
      return txt.slice(0, maxBytes);
    }
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (!value) continue;
        total += value.byteLength;
        if (total > maxBytes) {
          chunks.push(value.subarray(0, Math.max(0, maxBytes - (total - value.byteLength))));
          break;
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const merged = Buffer.concat(chunks.map((c) => Buffer.from(c)));
    const contentType = response.headers.get("content-type") || "";
    const charsetMatch = contentType.match(/charset=([^;\s]+)/i);
    if (charsetMatch) {
      try {
        return new TextDecoder(charsetMatch[1].trim(), { fatal: false }).decode(merged);
      } catch {
        // fall through to utf-8
      }
    }
    return new TextDecoder("utf-8", { fatal: false }).decode(merged);
  };

  app.post("/api/fetch-page", async (req, res) => {
    const body = req.body ?? {};
    const rawUrl = typeof body.url === "string" ? body.url.trim() : "";
    const maxCharsRaw = typeof body.maxChars === "number" ? body.maxChars : 3500;
    const maxChars = Math.min(8000, Math.max(500, Math.round(maxCharsRaw)));

    let currentUrl = await verifySafeExternalHost(rawUrl);
    if (!currentUrl) {
      res.status(400).json({ ok: false, error: "آدرس وب‌سایت نامعتبر یا غیرمجاز است." });
      return;
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 7500);
    res.on("close", () => {
      if (!res.writableEnded) {
        controller.abort();
      }
    });

    try {
      let upstream: Response | null = null;
      let redirects = 0;

      while (redirects <= 4) {
        upstream = await fetch(currentUrl.href, {
          method: "GET",
          redirect: "manual",
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
            Accept:
              "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5",
            "Accept-Language": "fa-IR,fa;q=0.9,en-US;q=0.8,en;q=0.7",
          },
          signal: controller.signal,
        });

        if (
          upstream.status >= 300 &&
          upstream.status < 400 &&
          upstream.headers.get("location")
        ) {
          const nextHref = new URL(
            upstream.headers.get("location")!,
            currentUrl.href
          ).href;
          const nextSafe = await verifySafeExternalHost(nextHref);
          if (!nextSafe) {
            res.status(400).json({
              ok: false,
              error: "تغییر مسیر به آدرس غیرمجاز مسدود شد.",
            });
            return;
          }
          currentUrl = nextSafe;
          redirects += 1;
          continue;
        }
        break;
      }

      if (!upstream) {
        res.status(502).json({ ok: false, error: "پاسخی از وب‌سایت دریافت نشد." });
        return;
      }

      if (!upstream.ok) {
        res.status(200).json({
          ok: false,
          url: currentUrl.href,
          status: upstream.status,
          error: `سایت پاسخ HTTP ${upstream.status} داد.`,
        });
        return;
      }

      const contentType = (upstream.headers.get("content-type") || "").toLowerCase();
      if (
        contentType &&
        !contentType.includes("text/html") &&
        !contentType.includes("application/xhtml") &&
        !contentType.includes("text/plain") &&
        !contentType.includes("text/markdown")
      ) {
        res.status(200).json({
          ok: false,
          url: currentUrl.href,
          error: "محتوای صفحه متنی/HTML نیست.",
        });
        return;
      }

      const rawHtml = await readBodyWithLimit(upstream, 1_500_000);
      const extracted = extractReadableText(rawHtml, contentType, maxChars);

      if (!extracted.text || extracted.text.length < 40) {
        res.status(200).json({
          ok: false,
          url: currentUrl.href,
          title: extracted.title,
          error: "متن قابل‌خواندنی در صفحه یافت نشد (احتمالاً صفحه نیازمند جاوااسکریپت یا محافظت‌شده است).",
        });
        return;
      }

      res.json({
        ok: true,
        url: currentUrl.href,
        title: extracted.title,
        text: extracted.text,
      });
    } catch (error) {
      const msg =
        controller.signal.aborted
          ? "مهلت باز کردن صفحه به پایان رسید."
          : error instanceof Error
            ? error.message
            : "خطا در دریافت صفحه.";
      res.status(200).json({ ok: false, url: currentUrl.href, error: msg });
    } finally {
      clearTimeout(timeoutId);
    }
  });

  app.post("/api/external-proxy", async (req, res) => {
    const body = req.body ?? {};
    const rawUrl = typeof body.url === "string" ? body.url.trim() : "";
    const parsedUrl = isSafeExternalUrl(rawUrl);
    if (!parsedUrl) {
      res.status(400).json({ error: "آدرس سرور خارجی نامعتبر یا غیرمجاز است." });
      return;
    }

    const method = body.method === "GET" ? "GET" : "POST";
    const headers: Record<string, string> = {};
    if (method === "POST") {
      headers["Content-Type"] = "application/json";
    }
    if (/ngrok/i.test(parsedUrl.href)) {
      headers["ngrok-skip-browser-warning"] = "true";
    }

    const abortController = new AbortController();
    res.on("close", () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    try {
      const upstream = await fetch(parsedUrl.href, {
        method,
        headers,
        body:
          method === "POST" && body.payload !== undefined
            ? JSON.stringify(body.payload)
            : undefined,
        signal: abortController.signal,
      });

      const contentType =
        upstream.headers.get("content-type") || "application/json; charset=utf-8";
      res.status(upstream.status);
      res.setHeader("Content-Type", contentType);
      res.setHeader("Cache-Control", "no-cache, no-transform");

      if (!upstream.body) {
        const text = await upstream.text().catch(() => "");
        res.end(text);
        return;
      }

      const reader = upstream.body.getReader();
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          if (!res.writableEnded && !abortController.signal.aborted) {
            res.write(Buffer.from(value));
          }
        }
      } finally {
        reader.releaseLock();
      }
      if (!res.writableEnded) {
        res.end();
      }
    } catch (error) {
      if (abortController.signal.aborted) return;
      const msg = error instanceof Error ? error.message : String(error);
      if (!res.headersSent) {
        res.status(502).json({
          error: `خطای پراکسی سرور در اتصال به ${parsedUrl.href}: ${msg}`,
        });
      } else if (!res.writableEnded) {
        res.end();
      }
    }
  });

  app.post("/api/web-search", async (req, res) => {
    const body = req.body ?? {};
    const query = typeof body.query === "string" ? body.query.trim() : "";
    if (!query) {
      res.status(400).json({ error: "متن جستجو خالی است." });
      return;
    }

    try {
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: DEFAULT_GEMINI_MODEL,
        input: query,
        system_instruction:
          "با استفاده از جستجوی وب، فقط حقایق دقیق، جدید و تأییدشده مربوط به پرسش کاربر را به‌صورت خلاصه و فارسی بنویس. تاریخ دقیق رویدادها را ذکر کن و از حدس‌زدن خودداری کن.",
        generation_config: {
          thinking_level: "minimal",
        },
        tools: [{ type: "google_search" }],
        store: false,
      });

      let summary = "";
      const sourcesMap = new Map<string, { url: string; title?: string }>();
      const steps = (interaction as { steps?: unknown[] }).steps;
      if (Array.isArray(steps)) {
        for (const step of steps) {
          if (!step || typeof step !== "object") continue;
          const stepObj = step as { type?: string; content?: unknown[] };
          if (stepObj.type !== "model_output" || !Array.isArray(stepObj.content)) {
            continue;
          }
          for (const block of stepObj.content) {
            if (!block || typeof block !== "object") continue;
            const blockObj = block as {
              type?: string;
              text?: string;
              annotations?: unknown[];
            };
            if (blockObj.type === "text" && typeof blockObj.text === "string") {
              summary += blockObj.text;
            }
            if (Array.isArray(blockObj.annotations)) {
              for (const ann of blockObj.annotations) {
                if (!ann || typeof ann !== "object") continue;
                const annObj = ann as {
                  type?: string;
                  url?: string;
                  title?: string;
                };
                if (
                  annObj.type === "url_citation" &&
                  typeof annObj.url === "string" &&
                  /^https?:\/\//i.test(annObj.url) &&
                  !sourcesMap.has(annObj.url)
                ) {
                  sourcesMap.set(annObj.url, {
                    url: annObj.url,
                    title:
                      typeof annObj.title === "string" ? annObj.title : undefined,
                  });
                }
              }
            }
          }
        }
      }

      if (!summary.trim() && typeof interaction.output_text === "string") {
        summary = interaction.output_text;
      }

      res.json({
        summary: summary.trim(),
        sources: Array.from(sourcesMap.values()).slice(0, 8),
      });
    } catch (error) {
      res.status(500).json({ error: formatGeminiErrorMessage(error) });
    }
  });

  app.post("/api/chat", async (req, res) => {
    const body = req.body ?? {};
    const sessionId =
      typeof body.sessionId === "string" && body.sessionId.trim()
        ? body.sessionId.trim()
        : "";
    const providerId =
      typeof body.provider === "string" ? body.provider.trim() : "gemini";
    const model = typeof body.model === "string" ? body.model.trim() : undefined;
    const systemPrompt =
      typeof body.systemPrompt === "string" ? body.systemPrompt : undefined;
    const rawMessages: unknown[] = Array.isArray(body.messages) ? body.messages : [];

    const messages: IncomingMessage[] = rawMessages
      .filter(
        (m): m is { role: "user" | "assistant"; content: string } =>
          Boolean(m) &&
          typeof m === "object" &&
          ((m as { role?: unknown }).role === "user" ||
            (m as { role?: unknown }).role === "assistant") &&
          typeof (m as { content?: unknown }).content === "string" &&
          (m as { content: string }).content.trim().length > 0
      )
      .map((m) => ({ role: m.role, content: m.content }));

    if (!sessionId) {
      res.status(400).json({ error: "شناسه گفتگو نامعتبر است." });
      return;
    }

    if (messages.length === 0) {
      res.status(400).json({ error: "هیچ پیامی برای ارسال وجود ندارد." });
      return;
    }

    // Set Server-Sent Events headers for real-time token streaming
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();

    const abortController = new AbortController();
    res.on("close", () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    const writeEvent = (payload: Record<string, unknown>) => {
      if (!res.writableEnded && !abortController.signal.aborted) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    const rawMaxOutput =
      typeof body.maxOutputTokens === "number"
        ? body.maxOutputTokens
        : typeof body.max_output_tokens === "number"
          ? body.max_output_tokens
          : undefined;
    const maxOutputTokens =
      typeof rawMaxOutput === "number" && Number.isFinite(rawMaxOutput) && rawMaxOutput > 0
        ? Math.round(rawMaxOutput)
        : undefined;
    const temperature =
      typeof body.temperature === "number"
        ? Math.min(2, Math.max(0, body.temperature))
        : undefined;
    const useWebSearch = Boolean(body.useWebSearch || body.enableWebSearch);
    const enableThinking = Boolean(body.enableThinking);
    const ollamaOptions = {
      num_predict:
        typeof body.num_predict === "number" && body.num_predict > 0
          ? Math.round(body.num_predict)
          : maxOutputTokens,
      temperature,
    };

    try {
      const provider = getProvider(providerId);
      await provider.streamChat({
        sessionId,
        messages,
        model,
        systemPrompt,
        maxOutputTokens,
        temperature,
        useWebSearch,
        enableWebSearch: useWebSearch,
        enableThinking,
        ollamaOptions,
        localEndpoint:
          typeof body.localEndpoint === "string" ? body.localEndpoint : undefined,
        images: Array.isArray(body.images)
          ? body.images.filter(
              (img: unknown): img is { data: string; mimeType: string } =>
                Boolean(img) &&
                typeof img === "object" &&
                typeof (img as { data?: unknown }).data === "string" &&
                (img as { data: string }).data.length > 0 &&
                typeof (img as { mimeType?: unknown }).mimeType === "string"
            )
          : undefined,
        attachments: Array.isArray(body.attachments) ? body.attachments : undefined,
        signal: abortController.signal,
        onDelta: (text) => {
          writeEvent({ type: "delta", text });
        },
        onSources: (sources) => {
          writeEvent({ type: "sources", sources });
        },
      });

      writeEvent({ type: "done" });
    } catch (error) {
      if (!abortController.signal.aborted) {
        const message = formatGeminiErrorMessage(error);
        writeEvent({ type: "error", message });
      }
    } finally {
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  const isProd = process.env.NODE_ENV === "production";
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get("*", (_req, res) => {
        res.sendFile(path.join(distPath, "index.html"));
      });
    }
  }

  app.listen(SERVER_PORT, "0.0.0.0", () => {
    console.log(`Server listening on http://localhost:${SERVER_PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
