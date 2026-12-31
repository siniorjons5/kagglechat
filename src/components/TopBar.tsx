import {
  Image as ImageIcon,
  Menu,
  MessageSquare,
  SlidersHorizontal,
  SquarePen,
  Timer,
} from "lucide-react";
import { useEffect, useState } from "react";
import {
  formatMilliseconds,
  formatSeconds,
} from "../hooks/useResponseTimer.ts";
import type { AppView, ServerProfile } from "../types/workspace.ts";

interface TopBarProps {
  activeView: AppView;
  elapsedMs: number;
  startedAtMs: number | null;
  formattedTime: string;
  isTimerRunning: boolean;
  hasRecordedTime: boolean;
  hasMessages: boolean;
  hasActiveCustomizations: boolean;
  activeTextServer: ServerProfile | null;
  activeImageServer: ServerProfile | null;
  onNewChat: () => void;
  onOpenMenu: () => void;
  onOpenServers: () => void;
  onOpenSettings: () => void;
}

const VIEW_TITLES: Record<AppView, string> = {
  chat: "گفتگوی زنده",
  transcribe: "تبدیل صوت طولانی",
  memory: "حافظه کلی",
  "image-prompt": "پرامپت عکس",
  servers: "سرورها و اکانت‌ها",
  snippets: "کدهای پایتون",
};

function statusDotClass(server: ServerProfile | null): string {
  if (!server) return "bg-[#4b5563]";
  if (server.status === "online") return "bg-emerald-400";
  if (server.status === "error") return "bg-rose-400";
  if (server.status === "testing") return "bg-teal-300 animate-pulse";
  return "bg-[#6b7280]";
}

function LiveTimerDisplay({
  startedAtMs,
  elapsedMs,
  formattedTime,
  isTimerRunning,
  hasRecordedTime,
}: {
  startedAtMs: number | null;
  elapsedMs: number;
  formattedTime: string;
  isTimerRunning: boolean;
  hasRecordedTime: boolean;
}) {
  const [liveMs, setLiveMs] = useState(elapsedMs);

  useEffect(() => {
    if (!isTimerRunning || startedAtMs === null) {
      setLiveMs(elapsedMs);
      return;
    }

    const tick = () => {
      setLiveMs(Math.max(0, performance.now() - startedAtMs));
    };
    tick();
    const id = window.setInterval(tick, 100);
    return () => window.clearInterval(id);
  }, [isTimerRunning, startedAtMs, elapsedMs]);

  const displayMs = isTimerRunning ? liveMs : elapsedMs;

  return (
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
      title={`زمان پاسخ‌دهی: ${formatMilliseconds(displayMs)}`}
    >
      <Timer className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span
        dir="ltr"
        className="font-mono text-[13px] tabular-nums tracking-tight whitespace-nowrap"
      >
        {isTimerRunning ? formatSeconds(displayMs) : formattedTime}
      </span>
    </div>
  );
}

export function TopBar({
  activeView,
  elapsedMs,
  startedAtMs,
  formattedTime,
  isTimerRunning,
  hasRecordedTime,
  hasMessages,
  hasActiveCustomizations,
  activeTextServer,
  activeImageServer,
  onNewChat,
  onOpenMenu,
  onOpenServers,
  onOpenSettings,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-white/[0.08] bg-[#0c0e11]/90 px-4 backdrop-blur-md sm:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={onOpenMenu}
          className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-white/[0.1] bg-[#14171c] text-[#e2e8f0] hover:bg-[#1b1f26] lg:hidden"
          aria-label="باز کردن منو"
        >
          <Menu className="h-4 w-4" aria-hidden="true" />
        </button>

        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate whitespace-nowrap text-sm font-semibold text-[#eceef2] sm:text-base">
            {VIEW_TITLES[activeView]}
          </span>
          <span
            dir="ltr"
            title="نسخه برنامه"
            className="shrink-0 whitespace-nowrap rounded-md border border-white/[0.08] bg-white/[0.04] px-1.5 py-0.5 font-mono text-[10.5px] font-medium tabular-nums text-[#9aa1ad]"
          >
            {__APP_VERSION__}
          </span>
        </div>

        <button
          type="button"
          onClick={onOpenServers}
          className="hidden cursor-pointer items-center gap-3 rounded-lg border border-white/[0.06] bg-[#12151a] px-3 py-1.5 text-[11.5px] text-[#9aa1ad] transition-colors hover:border-white/[0.16] hover:text-[#e2e8f0] md:flex"
          title="مدیریت سرورهای فعال"
        >
          <span className="flex items-center gap-1.5 whitespace-nowrap">
            <span
              className={`h-1.5 w-1.5 rounded-full ${statusDotClass(activeTextServer)}`}
              aria-hidden="true"
            />
            <MessageSquare className="h-3 w-3 text-[#7a8290]" aria-hidden="true" />
            <span>متنی:</span>
            <span className="max-w-[115px] truncate font-medium text-[#e2e8f0]">
              {activeTextServer?.name || "انتخاب نشده"}
            </span>
          </span>

          <span className="h-3 w-px bg-white/[0.1]" aria-hidden="true" />

          <span className="flex items-center gap-1.5 whitespace-nowrap">
            <span
              className={`h-1.5 w-1.5 rounded-full ${statusDotClass(activeImageServer)}`}
              aria-hidden="true"
            />
            <ImageIcon className="h-3 w-3 text-[#7a8290]" aria-hidden="true" />
            <span>تصویر:</span>
            <span className="max-w-[115px] truncate font-medium text-[#e2e8f0]">
              {activeImageServer?.name || "انتخاب نشده"}
            </span>
          </span>
        </button>
      </div>

      <div className="flex shrink-0 items-center gap-3">
        {activeView === "chat" ? (
          <>
            <LiveTimerDisplay
              startedAtMs={startedAtMs}
              elapsedMs={elapsedMs}
              formattedTime={formattedTime}
              isTimerRunning={isTimerRunning}
              hasRecordedTime={hasRecordedTime}
            />

            <span className="h-4 w-px bg-white/[0.1]" aria-hidden="true" />

            <button
              type="button"
              onClick={onOpenSettings}
              className={`relative inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/60 sm:px-3 ${
                hasActiveCustomizations
                  ? "border-teal-400/35 bg-teal-500/10 text-teal-200 hover:bg-teal-500/15"
                  : "border-white/[0.1] bg-[#14171c] text-[#e2e8f0] hover:border-white/[0.2] hover:bg-[#1b1f26]"
              }`}
              title="تنظیمات پیشرفته مدل و حافظه"
              aria-label="تنظیمات پیشرفته مدل و حافظه"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">تنظیمات</span>
            </button>

            <button
              type="button"
              onClick={onNewChat}
              className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.1] bg-[#14171c] px-2.5 text-xs font-medium text-[#e2e8f0] transition-colors duration-150 hover:border-white/[0.2] hover:bg-[#1b1f26] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/60 sm:px-3"
              title="شروع چت جدید و پاک کردن گفتگو"
            >
              <SquarePen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">
                {hasMessages ? "چت جدید" : "پاک کردن"}
              </span>
            </button>
          </>
        ) : null}
      </div>
    </header>
  );
}
