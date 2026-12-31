import "dotenv/config";
import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { createServer as createViteServer } from "vite";
import { SERVER_PORT } from "./server/config.ts";
import { enhanceImagePrompt } from "./server/promptEnhancer.ts";
import { formatGeminiErrorMessage } from "./server/providers/geminiProvider.ts";
import { getProvider, resetAllProviderSessions } from "./server/providers/index.ts";
import type { IncomingMessage } from "./server/providers/types.ts";
import { testServerConnection } from "./server/serverTester.ts";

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
