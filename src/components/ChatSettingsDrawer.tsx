import {
  Brain,
  ChevronDown,
  Globe,
  Lightbulb,
  RotateCcw,
  SlidersHorizontal,
  X,
  Zap,
} from "lucide-react";
import { useMemo, useState } from "react";
import {
  CONTEXT_WINDOW_OPTIONS,
  MODEL_CONTEXT_OPTIONS,
  RESPONSE_LENGTH_PRESETS,
  TONE_PRESETS,
} from "../config/defaults.ts";
import type {
  ChatMessage,
  GlobalMemoryItem,
  PerChatSettings,
} from "../types/chat.ts";
import {
  composeSystemInstruction,
  sliceMessagesForContext,
} from "../utils/promptBuilder.ts";

interface ChatSettingsDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  settings: PerChatSettings;
  onUpdate: (patch: Partial<PerChatSettings>) => void;
  onReset: () => void;
  messages: ChatMessage[];
  globalMemory: GlobalMemoryItem[];
  onOpenGlobalMemory: () => void;
}

export function ChatSettingsDrawer({
  isOpen,
  onClose,
  settings,
  onUpdate,
  onReset,
  messages,
  globalMemory,
  onOpenGlobalMemory,
}: ChatSettingsDrawerProps) {
  const [isAdvancedOpen, setIsAdvancedOpen] = useState(false);
  const [showPromptPreview, setShowPromptPreview] = useState(false);

  const activeGlobalCount = useMemo(
    () => globalMemory.filter((item) => item.enabled && item.content.trim()).length,
    [globalMemory]
  );

  const contextInfo = useMemo(
    () => sliceMessagesForContext(messages, settings),
    [messages, settings]
  );

  const composedPreview = useMemo(
    () =>
      composeSystemInstruction({
        globalMemory,
        perChatSettings: settings,
      }),
    [globalMemory, settings]
  );

  if (!isOpen) return null;

  const sanitizeNonNegativeInt = (val: number) => {
    if (!Number.isFinite(val) || val <= 0) return 0;
    return Math.round(val);
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />

      <aside
        className="relative z-10 flex h-full w-full max-w-md flex-col border-r border-white/[0.1] bg-[#0f1217] shadow-2xl"
        aria-label="تنظیمات پیشرفته مدل و حافظه"
      >
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-white/[0.08] px-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#f1f5f9]">
            <SlidersHorizontal className="h-4 w-4 text-teal-300" aria-hidden="true" />
            <span>تنظیمات مدل و حافظه</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[#8b93a1] hover:bg-white/[0.06] hover:text-white"
            aria-label="بستن تنظیمات"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="chat-scroll flex-1 space-y-6 overflow-y-auto p-5">
          {/* 1. Response Length Guidance (Soft prompt instruction) */}
          <section className="space-y-3">
            <div className="space-y-1">
              <span className="block text-xs font-semibold text-[#e2e8f0]">
                طول پاسخ (دستور به مدل)
              </span>
              <p className="text-[11px] leading-5 text-[#7a8290]">
                به‌جای قطع کردن وسط جمله، به خود مدل می‌گوید پاسخ را کوتاه یا مفصل بنویسد.
              </p>
            </div>

            <div className="grid grid-cols-5 gap-1.5">
              {RESPONSE_LENGTH_PRESETS.map((preset) => {
                const active = settings.responseLength === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onUpdate({ responseLength: preset.id })}
                    title={preset.description}
                    className={`cursor-pointer rounded-lg border px-1.5 py-2 text-[11px] font-medium transition-colors ${
                      active
                        ? "border-teal-400/45 bg-teal-500/15 text-teal-200"
                        : "border-white/[0.08] bg-[#14171c] text-[#9aa1ad] hover:border-white/[0.16] hover:text-[#e2e8f0]"
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </section>

          <hr className="border-white/[0.07]" />

          {/* 1b. Max Output Tokens (0 = Unlimited) */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <label
                htmlFor="max-output-tokens-num"
                className="text-xs font-semibold text-[#e2e8f0]"
              >
                سقف توکن خروجی (۰ = نامحدود)
              </label>
              <input
                id="max-output-tokens-num"
                dir="ltr"
                type="number"
                min={0}
                step={256}
                value={settings.maxOutputTokens}
                onChange={(e) =>
                  onUpdate({
                    maxOutputTokens: sanitizeNonNegativeInt(Number(e.target.value)),
                  })
                }
                className="h-8 w-24 rounded-lg border border-white/[0.1] bg-[#0b0d10] px-2.5 text-center font-mono text-xs tabular-nums text-[#f1f5f9] focus:border-teal-400/50 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {[
                { val: 0, label: "نامحدود" },
                { val: 1024, label: "1024" },
                { val: 2048, label: "2048" },
                { val: 4096, label: "4096" },
                { val: 8192, label: "8192" },
                { val: 16384, label: "16384" },
                { val: 32768, label: "32768" },
              ].map((preset) => (
                <button
                  key={preset.val}
                  type="button"
                  onClick={() => onUpdate({ maxOutputTokens: preset.val })}
                  className={`cursor-pointer rounded-md border px-2 py-1 text-[11px] transition-colors ${
                    preset.val > 0 ? "font-mono tabular-nums" : "font-medium"
                  } ${
                    settings.maxOutputTokens === preset.val
                      ? "border-teal-400/40 bg-teal-500/15 text-teal-200"
                      : "border-white/[0.07] bg-[#14171c] text-[#8b93a1] hover:text-[#e2e8f0]"
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-[#6f7785]">
              در حالت «نامحدود» هیچ محدودیتی (<code dir="ltr" className="font-mono text-[#9aa1ad]">num_predict</code>) ارسال نمی‌شود تا پاسخ نیمه‌کاره نماند. هر زمان خواستید با دکمه Stop متوقف کنید.
            </p>
          </section>

          <hr className="border-white/[0.07]" />

          {/* 1c. External Server Transfer Mode (default non-stream like fast HTML) */}
          <section className="space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#e2e8f0]">
              <Zap className="h-3.5 w-3.5 text-teal-300" aria-hidden="true" />
              <span>حالت دریافت پاسخ از سرور خارجی (Ollama / Kaggle)</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  {
                    id: "non-stream" as const,
                    label: "یک‌جا و سریع",
                    desc: "پیشنهادی (مثل HTML، بدون گیر کردن)",
                  },
                  {
                    id: "stream" as const,
                    label: "استریم زنده",
                    desc: "نمایش کلمه‌به‌کلمه",
                  },
                ]
              ).map((mode) => {
                const active = settings.externalStreamMode === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => onUpdate({ externalStreamMode: mode.id })}
                    className={`flex cursor-pointer flex-col items-start rounded-xl border px-3 py-2 text-start transition-colors ${
                      active
                        ? "border-teal-400/45 bg-teal-500/12 text-[#f1f5f9]"
                        : "border-white/[0.07] bg-[#14171c] text-[#cbd5e1] hover:border-white/[0.16]"
                    }`}
                  >
                    <span className="text-xs font-semibold">{mode.label}</span>
                    <span className="mt-0.5 text-[10.5px] text-[#8b93a1]">
                      {mode.desc}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          <hr className="border-white/[0.07]" />

          {/* 2. Web Search / Grounding Toggle */}
          <section className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#e2e8f0]">
                <Globe className="h-3.5 w-3.5 text-teal-300" aria-hidden="true" />
                <span>جستجوی اینترنتی (Web Search)</span>
              </div>
              <p className="text-[11.5px] leading-5 text-[#7a8290]">
                با فعال‌سازی، ابزار جستجوی گوگل در Gemini روشن می‌شود و منابع معتبر زیر پاسخ نمایش داده می‌شوند.
              </p>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={settings.useWebSearch}
              onClick={() => onUpdate({ useWebSearch: !settings.useWebSearch })}
              className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors ${
                settings.useWebSearch
                  ? "border-teal-400/50 bg-teal-500/30"
                  : "border-white/[0.12] bg-[#1a1f27]"
              }`}
            >
              <span
                className={`inline-block h-4 w-4 rounded-full transition-transform duration-150 ${
                  settings.useWebSearch ? "-translate-x-5.5 bg-teal-200" : "-translate-x-1 bg-[#8b93a1]"
                }`}
              />
            </button>
          </section>

          <hr className="border-white/[0.07]" />

          {/* 2b. Thinking Toggle (Default OFF) */}
          <section className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#e2e8f0]">
                <Lightbulb className="h-3.5 w-3.5 text-teal-300" aria-hidden="true" />
                <span>فعال‌سازی فکر کردن (Thinking)</span>
              </div>
              <p className="text-[11.5px] leading-5 text-[#7a8290]">
                به‌صورت پیش‌فرض خاموش است تا پاسخ‌ها سریع‌تر تولید شوند. برای Ollama مقدار{" "}
                <code dir="ltr" className="font-mono text-[#9aa1ad]">think</code> و برای Gemini مقدار{" "}
                <code dir="ltr" className="font-mono text-[#9aa1ad]">thinking_level</code> را کنترل می‌کند.
              </p>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={Boolean(settings.enableThinking)}
              onClick={() => onUpdate({ enableThinking: !settings.enableThinking })}
              className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors ${
                settings.enableThinking
                  ? "border-teal-400/50 bg-teal-500/30"
                  : "border-white/[0.12] bg-[#1a1f27]"
              }`}
            >
              <span
                className={`inline-block h-4 w-4 rounded-full transition-transform duration-150 ${
                  settings.enableThinking
                    ? "-translate-x-5.5 bg-teal-200"
                    : "-translate-x-1 bg-[#8b93a1]"
                }`}
              />
            </button>
          </section>

          <hr className="border-white/[0.07]" />

          {/* 3. Tone / Style Presets */}
          <section className="space-y-3">
            <span className="block text-xs font-semibold text-[#e2e8f0]">
              نوع لحن و سبک پاسخ‌دهی
            </span>

            <div className="grid grid-cols-1 gap-2">
              {TONE_PRESETS.map((preset) => {
                const active = settings.tonePreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onUpdate({ tonePreset: preset.id })}
                    className={`flex cursor-pointer flex-col items-start rounded-xl border px-3.5 py-2.5 text-start transition-colors ${
                      active
                        ? "border-teal-400/45 bg-teal-500/12 text-[#f1f5f9]"
                        : "border-white/[0.07] bg-[#14171c] text-[#cbd5e1] hover:border-white/[0.16]"
                    }`}
                  >
                    <span className="text-xs font-semibold">{preset.label}</span>
                    <span className="mt-0.5 text-[11px] text-[#8b93a1]">
                      {preset.description}
                    </span>
                  </button>
                );
              })}
            </div>

            <label className="block space-y-1.5 pt-1">
              <span className="text-[11.5px] font-medium text-[#cbd5e1]">
                دستورالعمل سفارشی لحن (اختیاری)
              </span>
              <input
                type="text"
                value={settings.customToneInstruction}
                onChange={(e) =>
                  onUpdate({ customToneInstruction: e.target.value })
                }
                placeholder="مثلاً: همیشه با مثال واقعی توضیح بده..."
                className="h-9 w-full rounded-lg border border-white/[0.1] bg-[#0b0d10] px-3 text-xs text-[#f1f5f9] placeholder:text-[#5c6472] focus:border-teal-400/50 focus:outline-none"
              />
            </label>
          </section>

          <hr className="border-white/[0.07]" />

          {/* 4. Per-Chat Temporary Memory */}
          <section className="space-y-2.5">
            <label
              htmlFor="per-chat-memory"
              className="block text-xs font-semibold text-[#e2e8f0]"
            >
              حافظه موقت این چت
            </label>
            <textarea
              id="per-chat-memory"
              rows={3}
              value={settings.perChatMemory}
              onChange={(e) => onUpdate({ perChatMemory: e.target.value })}
              placeholder="نکات کلیدی، قوانین یا اطلاعات خاصِ فقط همین گفتگو..."
              className="chat-scroll w-full rounded-xl border border-white/[0.1] bg-[#0b0d10] p-3 text-xs leading-6 text-[#f1f5f9] placeholder:text-[#5c6472] focus:border-teal-400/50 focus:outline-none"
            />
            <p className="text-[11px] text-[#6f7785]">
              فقط در همین گفتگو ذخیره و اعمال می‌شود و روی چت‌های دیگر اثری ندارد.
            </p>
          </section>

          <hr className="border-white/[0.07]" />

          {/* 5. Model Context (num_ctx), History Context & Input Limiter */}
          <section className="space-y-4">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="model-context-tokens"
                  className="text-xs font-semibold text-[#e2e8f0]"
                >
                  کانتکس داخلی سرور Ollama (<code dir="ltr" className="font-mono">num_ctx</code>)
                </label>
                <input
                  id="model-context-tokens"
                  dir="ltr"
                  type="number"
                  min={0}
                  step={1024}
                  value={settings.modelContextTokens}
                  onChange={(e) =>
                    onUpdate({
                      modelContextTokens: sanitizeNonNegativeInt(
                        Number(e.target.value)
                      ),
                    })
                  }
                  className="h-8 w-24 rounded-lg border border-white/[0.1] bg-[#0b0d10] px-2.5 text-center font-mono text-xs tabular-nums text-[#f1f5f9] focus:border-teal-400/50 focus:outline-none"
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {MODEL_CONTEXT_OPTIONS.map((opt) => {
                  const active = settings.modelContextTokens === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => onUpdate({ modelContextTokens: opt.value })}
                      className={`cursor-pointer rounded-md border px-2 py-1 text-[11px] transition-colors ${
                        opt.value > 0 ? "font-mono tabular-nums" : "font-medium"
                      } ${
                        active
                          ? "border-teal-400/45 bg-teal-500/15 text-teal-200"
                          : "border-white/[0.08] bg-[#14171c] text-[#9aa1ad] hover:text-[#e2e8f0]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] leading-5 text-[#6f7785]">
                روی Kaggle T4 x2 با حدود ۸.۵ گیگ VRAM آزاد، مقدار <code dir="ltr" className="font-mono text-[#9aa1ad]">8K</code> تا <code dir="ltr" className="font-mono text-[#9aa1ad]">16K</code> سریع و ایمن است. مقدار ۰ یعنی پیش‌فرض مدل.
              </p>
            </div>

            <div className="space-y-2.5 border-t border-white/[0.06] pt-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#e2e8f0]">
                  میزان تاریخچه ارسالی این چت
                </span>
                <span className="font-mono text-[11px] tabular-nums text-[#8b93a1]">
                  {contextInfo.messages.length} / {contextInfo.totalValidMessages} پیام (~
                  {contextInfo.estimatedTokens} tok)
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {CONTEXT_WINDOW_OPTIONS.map((opt) => {
                  const active = settings.contextWindowLimit === opt.value;
                  return (
                    <button
                      key={String(opt.value)}
                      type="button"
                      onClick={() => onUpdate({ contextWindowLimit: opt.value })}
                      className={`cursor-pointer whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                        active
                          ? "border-teal-400/45 bg-teal-500/15 text-teal-200"
                          : "border-white/[0.08] bg-[#14171c] text-[#9aa1ad] hover:border-white/[0.16] hover:text-[#e2e8f0]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <label className="flex items-center justify-between gap-3 pt-1 text-xs text-[#9aa1ad]">
                <span>سقف تقریبی توکن تاریخچه (۰ = نامحدود)</span>
                <input
                  dir="ltr"
                  type="number"
                  min={0}
                  step={512}
                  value={settings.maxContextTokens}
                  onChange={(e) =>
                    onUpdate({
                      maxContextTokens: sanitizeNonNegativeInt(
                        Number(e.target.value)
                      ),
                    })
                  }
                  className="h-8 w-24 rounded-lg border border-white/[0.1] bg-[#0b0d10] px-2.5 text-center font-mono text-xs tabular-nums text-[#f1f5f9] focus:border-teal-400/50 focus:outline-none"
                />
              </label>
            </div>

            <div className="space-y-2.5 border-t border-white/[0.06] pt-3">
              <div className="flex items-center justify-between gap-3">
                <label
                  htmlFor="max-input-tokens"
                  className="text-xs font-semibold text-[#e2e8f0]"
                >
                  سقف توکن پیام ورودی (۰ = نامحدود)
                </label>
                <input
                  id="max-input-tokens"
                  dir="ltr"
                  type="number"
                  min={0}
                  step={256}
                  value={settings.maxInputTokens}
                  onChange={(e) =>
                    onUpdate({
                      maxInputTokens: sanitizeNonNegativeInt(
                        Number(e.target.value)
                      ),
                    })
                  }
                  className="h-8 w-24 rounded-lg border border-white/[0.1] bg-[#0b0d10] px-2.5 text-center font-mono text-xs tabular-nums text-[#f1f5f9] focus:border-teal-400/50 focus:outline-none"
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { val: 0, label: "نامحدود" },
                  { val: 512, label: "512" },
                  { val: 1024, label: "1024" },
                  { val: 2048, label: "2048" },
                  { val: 4096, label: "4096" },
                  { val: 8192, label: "8192" },
                  { val: 16384, label: "16384" },
                ].map((opt) => (
                  <button
                    key={opt.val}
                    type="button"
                    onClick={() => onUpdate({ maxInputTokens: opt.val })}
                    className={`cursor-pointer rounded-md border px-2 py-1 text-[11px] transition-colors ${
                      opt.val > 0 ? "font-mono tabular-nums" : "font-medium"
                    } ${
                      settings.maxInputTokens === opt.val
                        ? "border-teal-400/45 bg-teal-500/15 text-teal-200"
                        : "border-white/[0.08] bg-[#14171c] text-[#9aa1ad] hover:text-[#e2e8f0]"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </section>

          <hr className="border-white/[0.07]" />

          {/* 6. Global Memory Override for this chat */}
          <section className="space-y-3 rounded-xl border border-white/[0.07] bg-[#13171d] p-3.5">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#e2e8f0]">
                  <Brain className="h-3.5 w-3.5 text-teal-300" aria-hidden="true" />
                  <span>غیرفعال‌سازی حافظه کلی در این چت</span>
                </div>
                <p className="mt-1 text-[11px] text-[#7a8290]">
                  {activeGlobalCount > 0
                    ? `${activeGlobalCount} آیتم فعال در حافظه کلی دارید.`
                    : "هنوز آیتم فعالی در حافظه کلی ثبت نشده."}
                </p>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={settings.disableGlobalMemory}
                onClick={() =>
                  onUpdate({
                    disableGlobalMemory: !settings.disableGlobalMemory,
                  })
                }
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors ${
                  settings.disableGlobalMemory
                    ? "border-amber-400/50 bg-amber-500/25"
                    : "border-white/[0.12] bg-[#1a1f27]"
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 rounded-full transition-transform duration-150 ${
                    settings.disableGlobalMemory
                      ? "-translate-x-5.5 bg-amber-300"
                      : "-translate-x-1 bg-[#8b93a1]"
                  }`}
                />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenGlobalMemory();
              }}
              className="cursor-pointer text-[11.5px] font-medium text-teal-300 hover:text-teal-200"
            >
              مدیریت حافظه کلی ←
            </button>
          </section>

          {/* 7. Accordion: Advanced Model Parameters */}
          <section className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#12151a]">
            <button
              type="button"
              onClick={() => setIsAdvancedOpen((v) => !v)}
              className="flex w-full cursor-pointer items-center justify-between px-4 py-3 text-xs font-semibold text-[#e2e8f0] hover:bg-white/[0.03]"
              aria-expanded={isAdvancedOpen}
            >
              <span>تنظیمات تخصصی مدل</span>
              <ChevronDown
                className={`h-4 w-4 text-[#8b93a1] transition-transform duration-150 ${
                  isAdvancedOpen ? "rotate-180" : ""
                }`}
                aria-hidden="true"
              />
            </button>

            {isAdvancedOpen ? (
              <div className="space-y-4 border-t border-white/[0.06] px-4 py-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#cbd5e1]">میزان خلاقیت (Temperature)</span>
                    <span
                      dir="ltr"
                      className="font-mono text-xs tabular-nums text-teal-300"
                    >
                      {settings.temperature.toFixed(1)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={2}
                    step={0.1}
                    value={settings.temperature}
                    onChange={(e) =>
                      onUpdate({
                        temperature: Math.min(
                          2,
                          Math.max(0, Number(e.target.value))
                        ),
                      })
                    }
                    className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-white/[0.1] accent-teal-400"
                  />
                  <div
                    dir="ltr"
                    className="flex justify-between font-mono text-[10px] text-[#6b7280]"
                  >
                    <span>0.0 دقیق</span>
                    <span>0.7 متعادل</span>
                    <span>2.0 خلاق</span>
                  </div>
                  <p className="text-[11px] text-[#6f7785]">
                    مقدار خلاقیت برای مدل‌های سازگار مثل Ollama ارسال می‌شود.
                  </p>
                </div>

                <div className="space-y-2 border-t border-white/[0.06] pt-3">
                  <button
                    type="button"
                    onClick={() => setShowPromptPreview((v) => !v)}
                    className="cursor-pointer text-[11.5px] text-[#9aa1ad] hover:text-[#f1f5f9]"
                  >
                    {showPromptPreview
                      ? "مخفی کردن پیش‌نمایش systemInstruction"
                      : "مشاهده پیش‌نمایش systemInstruction نهایی"}
                  </button>

                  {showPromptPreview ? (
                    <pre className="chat-scroll max-h-40 overflow-auto whitespace-pre-wrap rounded-lg border border-white/[0.06] bg-[#0a0c0f] p-2.5 text-[11.5px] leading-6 text-[#cbd5e1]">
                      {composedPreview || "خالی"}
                    </pre>
                  ) : null}
                </div>

                <button
                  type="button"
                  onClick={onReset}
                  className="inline-flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#171b22] text-xs font-medium text-[#e2e8f0] transition-colors hover:border-white/[0.2] hover:bg-[#1f242e]"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>بازگردانی به پیش‌فرض این چت</span>
                </button>
              </div>
            ) : null}
          </section>
        </div>
      </aside>
    </div>
  );
}
