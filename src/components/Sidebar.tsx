import {
  AudioLines,
  Brain,
  Code2,
  Image as ImageIcon,
  MessageSquare,
  Server,
  X,
} from "lucide-react";
import { APP_TITLE } from "../config/defaults.ts";
import type { AppView, ServerProfile } from "../types/workspace.ts";

interface SidebarProps {
  activeView: AppView;
  onSelectView: (view: AppView) => void;
  isOpen: boolean;
  onClose: () => void;
  activeTextServer: ServerProfile | null;
  activeImageServer: ServerProfile | null;
}

const NAV_ITEMS: Array<{
  id: AppView;
  label: string;
  icon: typeof MessageSquare;
}> = [
  { id: "chat", label: "گفتگوی زنده", icon: MessageSquare },
  { id: "transcribe", label: "تبدیل صوت طولانی", icon: AudioLines },
  { id: "memory", label: "حافظه کلی", icon: Brain },
  { id: "image-prompt", label: "پرامپت عکس", icon: ImageIcon },
  { id: "servers", label: "سرورها و اکانت‌ها", icon: Server },
  { id: "snippets", label: "کدهای پایتون", icon: Code2 },
];

export function Sidebar({
  activeView,
  onSelectView,
  isOpen,
  onClose,
  activeTextServer,
  activeImageServer,
}: SidebarProps) {
  const handleSelect = (view: AppView) => {
    onSelectView(view);
    onClose();
  };

  return (
    <>
      {isOpen ? (
        <div
          className="fixed inset-0 z-30 bg-black/60 backdrop-blur-[1px] lg:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      ) : null}

      <aside
        className={`fixed inset-y-0 right-0 z-40 flex w-64 shrink-0 flex-col border-l border-white/[0.08] bg-[#0f1216] transition-transform duration-200 ease-out lg:static lg:translate-x-0 ${
          isOpen ? "translate-x-0" : "translate-x-full"
        }`}
      >
        <div className="flex h-14 items-center justify-between border-b border-white/[0.08] px-4">
          <span className="whitespace-nowrap text-base font-semibold tracking-tight text-[#f1f5f9]">
            {APP_TITLE}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[#8b93a1] hover:bg-white/[0.06] hover:text-white lg:hidden"
            aria-label="بستن منو"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 p-3" aria-label="بخش‌های برنامه">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                className={`flex w-full cursor-pointer items-center gap-3 whitespace-nowrap rounded-xl px-3 py-2.5 text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/60 ${
                  isActive
                    ? "bg-[#1a1f27] text-[#f1f5f9] border border-white/[0.08]"
                    : "border border-transparent text-[#9aa1ad] hover:bg-white/[0.04] hover:text-[#e2e8f0]"
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    isActive ? "text-teal-300" : "text-[#7a8290]"
                  }`}
                  aria-hidden="true"
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-white/[0.08] p-3.5 text-xs">
          <button
            type="button"
            onClick={() => handleSelect("servers")}
            className="w-full cursor-pointer space-y-2 rounded-xl border border-white/[0.06] bg-[#13171d] p-3 text-start transition-colors hover:border-white/[0.14]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#7a8290]">متنی فعال</span>
              <span className="truncate font-medium text-[#e2e8f0]">
                {activeTextServer?.model || activeTextServer?.name || "انتخاب نشده"}
              </span>
            </div>
            <div className="h-px bg-white/[0.05]" />
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#7a8290]">تصویر فعال</span>
              <span className="truncate font-medium text-[#e2e8f0]">
                {activeImageServer?.model || activeImageServer?.name || "انتخاب نشده"}
              </span>
            </div>
          </button>
        </div>
      </aside>
    </>
  );
}
