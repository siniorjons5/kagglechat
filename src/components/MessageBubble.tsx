import { AlertCircle, Check, Copy } from "lucide-react";
import { useState } from "react";
import { formatSeconds } from "../hooks/useResponseTimer.ts";
import type { ChatMessage } from "../types/chat.ts";
import { MarkdownContent } from "./MarkdownContent.tsx";

interface MessageBubbleProps {
  message: ChatMessage;
}

export function MessageBubble({ message }: MessageBubbleProps) {
  const [copied, setCopied] = useState(false);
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
        <div className="max-w-[85%] rounded-2xl rounded-tr-md border border-white/[0.08] bg-[#1a1f27] px-4 py-3 text-[15px] leading-[1.8] text-[#f1f5f9] sm:max-w-[78%]">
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

  return (
    <div className="msg-enter group flex justify-end">
      <div className="w-full max-w-[94%] rounded-2xl rounded-tl-md border border-white/[0.07] bg-[#12151a] px-4 py-3.5 sm:max-w-[86%] sm:px-5">
        {isWaitingForFirstToken ? (
          <div className="flex items-center gap-2 py-0.5 text-sm text-[#9aa1ad]">
            <span>در حال نوشتن</span>
            <span className="streaming-caret" aria-hidden="true" />
          </div>
        ) : (
          <MarkdownContent
            content={message.content}
            isStreaming={message.isStreaming}
          />
        )}

        {!message.isStreaming && message.content ? (
          <div className="mt-3 flex items-center justify-between gap-3 border-t border-white/[0.05] pt-2 text-[12px] text-[#7a8290]">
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

            {typeof message.durationMs === "number" ? (
              <span dir="ltr" className="font-mono text-[11px] tabular-nums text-[#6b7280]">
                {formatSeconds(message.durationMs)}
              </span>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
