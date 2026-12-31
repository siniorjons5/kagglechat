import { STARTER_PROMPTS } from "../config/defaults.ts";

interface EmptyStateProps {
  onSelectPrompt: (prompt: string) => void;
}

export function EmptyState({ onSelectPrompt }: EmptyStateProps) {
  return (
    <div className="chat-scroll flex min-h-0 flex-1 items-center justify-center overflow-y-auto px-4 py-10 sm:px-6">
      <div className="w-full max-w-2xl">
        <div className="mb-8 text-center">
          <h1
            className="text-2xl font-semibold tracking-tight text-[#f1f5f9] sm:text-3xl"
            style={{ textWrap: "balance" }}
          >
            چطور می‌توانم کمکتان کنم؟
          </h1>
          <p className="mt-2.5 text-sm leading-7 text-[#8b93a1]">
            سؤال خود را بنویسید تا پاسخ به‌صورت زنده و لحظه‌ای نمایش داده شود.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {STARTER_PROMPTS.map((item) => (
            <button
              key={item.title}
              type="button"
              onClick={() => onSelectPrompt(item.prompt)}
              className="group flex cursor-pointer flex-col items-start rounded-xl border border-white/[0.08] bg-[#12151a] p-4 text-start transition-colors duration-150 hover:border-white/[0.18] hover:bg-[#171b22] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/60"
            >
              <span className="text-xs font-medium text-teal-300/90">
                {item.title}
              </span>
              <span className="mt-1.5 text-[13.5px] leading-6 text-[#cbd5e1] transition-colors group-hover:text-white">
                {item.prompt}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
