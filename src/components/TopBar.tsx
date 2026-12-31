import { SquarePen, Timer } from "lucide-react";
import { APP_TITLE } from "../config/defaults.ts";

interface TopBarProps {
  formattedTime: string;
  isTimerRunning: boolean;
  hasRecordedTime: boolean;
  hasMessages: boolean;
  onNewChat: () => void;
}

export function TopBar({
  formattedTime,
  isTimerRunning,
  hasRecordedTime,
  hasMessages,
  onNewChat,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center justify-between gap-4 border-b border-white/[0.08] bg-[#0c0e11]/90 px-4 backdrop-blur-md sm:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <span className="truncate whitespace-nowrap text-base font-semibold tracking-tight text-[#eceef2]">
          {APP_TITLE}
        </span>
      </div>

      <div className="flex shrink-0 items-center gap-3 sm:gap-4">
        <div
          className={`flex items-center gap-1.5 text-xs font-medium transition-colors duration-150 ${
            isTimerRunning
              ? "text-teal-300"
              : hasRecordedTime
                ? "text-[#cbd5e1]"
                : "text-[#6b7280]"
          }`}
          aria-live="polite"
          aria-label="زمان پاسخ‌دهی"
          title="زمان پاسخ‌دهی"
        >
          <Timer className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span
            dir="ltr"
            className="font-mono text-[13px] tabular-nums tracking-tight whitespace-nowrap"
          >
            {formattedTime}
          </span>
        </div>

        <span className="h-4 w-px bg-white/[0.1]" aria-hidden="true" />

        <button
          type="button"
          onClick={onNewChat}
          className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.1] bg-[#14171c] px-3 text-xs font-medium text-[#e2e8f0] transition-colors duration-150 hover:border-white/[0.2] hover:bg-[#1b1f26] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/60"
          title="شروع چت جدید و پاک کردن گفتگو"
        >
          <SquarePen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{hasMessages ? "چت جدید" : "پاک کردن"}</span>
        </button>
      </div>
    </header>
  );
}
