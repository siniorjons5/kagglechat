import { ArrowDown } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatMessage } from "../types/chat.ts";
import { MessageBubble } from "./MessageBubble.tsx";

interface MessageListProps {
  messages: ChatMessage[];
  isStreaming: boolean;
}

export function MessageList({ messages, isStreaming }: MessageListProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const shouldStickRef = useRef(true);
  const [showScrollButton, setShowScrollButton] = useState(false);

  const handleScroll = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const isNearBottom = distanceFromBottom < 96;
    shouldStickRef.current = isNearBottom;
    setShowScrollButton(!isNearBottom);
  }, []);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = "smooth") => {
    shouldStickRef.current = true;
    bottomRef.current?.scrollIntoView({ behavior, block: "end" });
    setShowScrollButton(false);
  }, []);

  const lastMessage = messages[messages.length - 1];
  const lastContentLength = lastMessage?.content.length ?? 0;
  const lastThinkingLength = lastMessage?.thinking?.length ?? 0;
  const scrollRafRef = useRef<number | null>(null);

  // Batch auto-scroll via rAF so fast streaming never causes layout thrashing.
  useEffect(() => {
    if (!shouldStickRef.current) return;
    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const el = containerRef.current;
      if (el && shouldStickRef.current) {
        el.scrollTop = el.scrollHeight;
      }
    });
  }, [messages.length, lastContentLength, lastThinkingLength, isStreaming]);

  useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) {
        window.cancelAnimationFrame(scrollRafRef.current);
      }
    };
  }, []);

  // Always snap near bottom immediately when the user sends a new message.
  useEffect(() => {
    if (lastMessage?.role === "user") {
      shouldStickRef.current = true;
      bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [lastMessage?.id, lastMessage?.role]);

  return (
    <div className="relative min-h-0 flex-1">
      <div
        ref={containerRef}
        onScroll={handleScroll}
        className="chat-scroll h-full overflow-y-auto px-4 pb-6 pt-6 sm:px-6"
      >
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
          {messages.map((message) => (
            <MessageBubble key={message.id} message={message} />
          ))}
          <div ref={bottomRef} className="h-1 shrink-0" />
        </div>
      </div>

      {showScrollButton ? (
        <button
          type="button"
          onClick={() => scrollToBottom("smooth")}
          aria-label="رفتن به آخرین پیام"
          className="absolute bottom-4 left-1/2 flex h-9 w-9 -translate-x-1/2 cursor-pointer items-center justify-center rounded-full border border-white/[0.12] bg-[#161a21]/95 text-[#e2e8f0] shadow-lg backdrop-blur-sm transition-colors hover:border-white/[0.25] hover:bg-[#1f242e] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/60"
        >
          <ArrowDown className="h-4 w-4" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}
