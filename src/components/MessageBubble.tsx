import {
  AlertCircle,
  AudioLines,
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Lightbulb,
} from "lucide-react";
import { memo, useState } from "react";
import {
  formatMilliseconds,
  formatSeconds,
} from "../hooks/useResponseTimer.ts";
import type { ChatMessage } from "../types/chat.ts";
import { MarkdownContent } from "./MarkdownContent.tsx";

interface MessageBubbleProps {
  message: ChatMessage;
}

export const MessageBubble = memo(function MessageBubble({
  message,
}: MessageBubbleProps) {
  const [copied, setCopied] = useState(false);
  const [isThinkingOpen, setIsThinkingOpen] = useState(false);
  const isUser = message.role === "user";

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // clipboard unavailable
    }
  };

  if (isUser) {
    return (
      <div className="msg-enter flex justify-start">
        <div className="max-w-[85%] space-y-2 rounded-2xl rounded-tr-md border border-white/[0.08] bg-[#1a1f27] px-4 py-3 text-[15px] leading-[1.8] text-[#f1f5f9] sm:max-w-[78%]">
          {message.attachments && message.attachments.length > 0 ? (
            <div className="flex flex-wrap gap-2 pb-1">
              {message.attachments.map((file) => {
                const imageSrc =
                  file.type === "image"
                    ? file.previewUrl ||
                      (file.data
                        ? `data:${file.mimeType || "image/png"};base64,${file.data}`
                        : undefined)
                    : undefined;

                if (imageSrc) {
                  return (
                    <div
                      key={file.id}
                      className="overflow-hidden rounded-xl border border-white/[0.1] bg-[#111419]"
                    >
                      <img
                        src={imageSrc}
                        alt={file.name}
                        className="max-h-52 max-w-[260px] object-contain"
                      />
                    </div>
                  );
                }

                return (
                  <div
                    key={file.id}
                    className="flex items-center gap-2 rounded-lg border border-white/[0.08] bg-[#111419] px-2.5 py-1.5 text-xs text-[#cbd5e1]"
                  >
                    {file.type === "image" ? (
                      <ImageIcon className="h-3.5 w-3.5 shrink-0 text-teal-300" aria-hidden="true" />
                    ) : file.type === "xlsx" ? (
                      <FileSpreadsheet className="h-3.5 w-3.5 shrink-0 text-emerald-300" aria-hidden="true" />
                    ) : file.type === "audio" ? (
                      <AudioLines className="h-3.5 w-3.5 shrink-0 text-sky-300" aria-hidden="true" />
                    ) : (
                      <FileText
                        className={`h-3.5 w-3.5 shrink-0 ${
                          file.type === "pdf"
                            ? "text-rose-300"
                            : file.type === "docx"
                              ? "text-blue-300"
                              : "text-[#9aa1ad]"
                        }`}
                        aria-hidden="true"
                      />
                    )}
                    <span className="max-w-[180px] truncate">{file.name}</span>
                    {file.scannedPageCount ? (
                      <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-[#9aa1ad]">
                        {file.scannedPageCount} صفحه اسکن
                      </span>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : null}
          <p className="whitespace-pre-wrap break-words">{message.content}</p>
        </div>
      </div>
    );
  }

  if (message.error) {
    return (
      <div className="msg-enter flex justify-end">
        <div className="flex max-w-[90%] items-start gap-2.5 rounded-2xl rounded-tl-md border border-rose-500/25 bg-rose-950/30 px-4 py-3 text-sm leading-7 text-rose-200 sm:max-w-[82%]">
          <AlertCircle className="mt-1 h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
          <p className="whitespace-pre-wrap break-words">{message.content}</p>
        </div>
      </div>
    );
  }

  const isWaitingForFirstToken = message.isStreaming && !message.content;
  const hasThinking = Boolean(message.thinking && message.thinking.trim());
  const showThinkingContent =
    hasThinking && (isThinkingOpen || isWaitingForFirstToken);

  return (
    <div className="msg-enter group flex justify-end">
      <div className="w-full max-w-[94%] rounded-2xl rounded-tl-md border border-white/[0.07] bg-[#12151a] px-4 py-3.5 sm:max-w-[86%] sm:px-5">
        {hasThinking ? (
          <div className="mb-3 overflow-hidden rounded-xl border border-white/[0.08] bg-[#161a21]">
            <button
              type="button"
              onClick={() => setIsThinkingOpen((prev) => !prev)}
              aria-expanded={showThinkingContent}
              className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-[11.5px] font-medium text-[#9aa1ad] transition-colors hover:bg-white/[0.03] hover:text-[#e2e8f0]"
            >
              <span className="flex items-center gap-1.5">
                <Lightbulb className="h-3.5 w-3.5 text-teal-300/80" aria-hidden="true" />
                <span>
                  {isWaitingForFirstToken ? "در حال فکر کردن..." : "فکر کردن مدل"}
                </span>
              </span>
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform duration-150 ${
                  showThinkingContent ? "rotate-180" : ""
                }`}
                aria-hidden="true"
              />
            </button>

            {showThinkingContent ? (
              <div className="chat-scroll max-h-60 overflow-y-auto whitespace-pre-wrap break-words border-t border-white/[0.06] px-3 py-2.5 text-[12px] leading-6 text-[#8b93a1]">
                {message.thinking}
              </div>
            ) : null}
          </div>
        ) : null}

        {isWaitingForFirstToken ? (
          <div className="flex items-center gap-2 py-0.5 text-sm text-[#9aa1ad]">
            <span>{hasThinking ? "در حال آماده‌سازی پاسخ" : "در حال دریافت پاسخ"}</span>
            <span className="streaming-caret" aria-hidden="true" />
          </div>
        ) : (
          <MarkdownContent
            content={message.content}
            isStreaming={message.isStreaming}
          />
        )}

        {!message.isStreaming && message.sources && message.sources.length > 0 ? (
          <div className="mt-3 border-t border-white/[0.05] pt-2.5">
            <span className="mb-1.5 block text-[11px] font-medium text-[#8b93a1]">
              منابع وب
            </span>
            <div className="flex flex-wrap gap-x-3 gap-y-1">
              {message.sources.map((src) => {
                let hostname = src.url;
                try {
                  hostname = new URL(src.url).hostname.replace(/^www\./, "");
                } catch {
                  // keep raw url
                }
                return (
                  <a
                    key={src.url}
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11.5px] text-teal-300/90 transition-colors hover:text-teal-200 hover:underline"
                  >
                    <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span className="max-w-[200px] truncate">
                      {src.title || hostname}
                    </span>
                  </a>
                );
              })}
            </div>
          </div>
        ) : null}

        {message.content ? (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.05] pt-2 text-[12px] text-[#7a8290]">
            {!message.isStreaming ? (
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 transition-colors hover:bg-white/[0.05] hover:text-[#e2e8f0] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-teal-400/60"
                aria-label="کپی پاسخ"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-teal-400" aria-hidden="true" />
                    <span className="text-teal-300">کپی شد</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>کپی</span>
                  </>
                )}
              </button>
            ) : (
              <span className="text-[11px] text-teal-300/80">در حال استریم...</span>
            )}

            <div
              dir="ltr"
              className="flex items-center gap-2 font-mono text-[11px] tabular-nums text-[#7a8290]"
            >
              {typeof message.tokensPerSec === "number" &&
              Number.isFinite(message.tokensPerSec) &&
              message.tokensPerSec > 0 ? (
                <span
                  title={
                    message.metricsSource === "server"
                      ? `سرعت دقیق سرور Ollama${typeof message.tokenCount === "number" ? ` (${message.tokenCount} tok)` : ""}`
                      : "سرعت تقریبی تولید توکن"
                  }
                >
                  {message.metricsSource === "server" ? "" : "~"}
                  {message.tokensPerSec.toFixed(1)} tok/s
                </span>
              ) : !message.isStreaming && typeof message.durationMs === "number" ? (
                <span title="زمان پاسخ کمتر از 0.05 ثانیه بود یا آمار تولید در دسترس نیست">
                  -- tok/s
                </span>
              ) : null}

              {typeof message.durationMs === "number" ? (
                <>
                  <span className="text-white/[0.18]" aria-hidden="true">
                    ·
                  </span>
                  <span
                    title={
                      message.metricsSource === "server"
                        ? `زمان دقیق سرور: ${formatMilliseconds(message.durationMs)}`
                        : `زمان کل: ${formatMilliseconds(message.durationMs)}`
                    }
                  >
                    {formatSeconds(message.durationMs)}
                  </span>
                </>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
});
