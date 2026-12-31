import { ArrowUp, Square } from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";

interface ChatInputProps {
  isStreaming: boolean;
  onSend: (text: string) => void;
  onStop: () => void;
  /** Reserved extension slot for future attachment/search/model controls. */
  toolbarSlot?: ReactNode;
}

const MAX_TEXTAREA_HEIGHT = 180;

export function ChatInput({
  isStreaming,
  onSend,
  onStop,
  toolbarSlot,
}: ChatInputProps) {
  const [value, setValue] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, MAX_TEXTAREA_HEIGHT)}px`;
  }, [value]);

  const submit = () => {
    const trimmed = value.trim();
    if (!trimmed || isStreaming) return;
    onSend(trimmed);
    setValue("");
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
      textareaRef.current.focus();
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();
      submit();
    }
  };

  const canSend = value.trim().length > 0 && !isStreaming;

  return (
    <div className="shrink-0 bg-gradient-to-t from-[#0c0e11] via-[#0c0e11] to-transparent px-4 pb-4 pt-2 sm:px-6 sm:pb-5">
      <div className="mx-auto w-full max-w-3xl">
        <div className="flex flex-col rounded-2xl border border-white/[0.1] bg-[#14171c] p-2.5 transition-colors duration-150 focus-within:border-white/[0.22]">
          <div className="flex items-end gap-2.5">
            <textarea
              ref={textareaRef}
              rows={1}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="پیام خود را بنویسید..."
              aria-label="متن پیام"
              className="chat-scroll max-h-[180px] min-h-[42px] flex-1 resize-none bg-transparent px-2 py-2 text-[15px] leading-7 text-[#f1f5f9] placeholder:text-[#6b7280] focus:outline-none"
            />

            {isStreaming ? (
              <button
                type="button"
                onClick={onStop}
                aria-label="توقف پاسخ"
                title="توقف پاسخ"
                className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-white/[0.14] bg-white/[0.08] text-[#f1f5f9] transition-colors hover:bg-white/[0.16] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/60"
              >
                <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                onClick={submit}
                disabled={!canSend}
                aria-label="ارسال پیام"
                title="ارسال پیام (Enter)"
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/60 ${
                  canSend
                    ? "cursor-pointer bg-[#f1f5f9] text-[#0c0e11] hover:bg-white"
                    : "cursor-not-allowed bg-white/[0.06] text-[#5c6472]"
                }`}
              >
                <ArrowUp className="h-4.5 w-4.5" strokeWidth={2.2} aria-hidden="true" />
              </button>
            )}
          </div>

          {toolbarSlot ? (
            <div className="mt-2 flex items-center gap-2 border-t border-white/[0.06] pt-2">
              {toolbarSlot}
            </div>
          ) : null}
        </div>

        <div className="mt-2 flex items-center justify-center gap-2 text-[11.5px] text-[#666e7d]">
          <span>ارسال با Enter</span>
          <span aria-hidden="true">·</span>
          <span>خط جدید با Shift+Enter</span>
        </div>
      </div>
    </div>
  );
}
