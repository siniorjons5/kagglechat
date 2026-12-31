import { Check, Copy, Loader2, RotateCcw, Wand2 } from "lucide-react";
import { useMemo, useState } from "react";
import {
  IMAGE_ASPECT_PRESETS,
  IMAGE_LIGHTING_PRESETS,
  IMAGE_QUALITY_PRESETS,
  IMAGE_STYLE_PRESETS,
  type PromptPresetOption,
} from "../config/defaults.ts";
import { formatSeconds } from "../hooks/useResponseTimer.ts";

interface PresetGroupProps {
  title: string;
  options: PromptPresetOption[];
  selectedId: string;
  onSelect: (id: string) => void;
}

function PresetGroup({ title, options, selectedId, onSelect }: PresetGroupProps) {
  return (
    <div className="space-y-2">
      <span className="block text-xs font-medium text-[#cbd5e1]">{title}</span>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => {
          const active = selectedId === option.id;
          return (
            <button
              key={option.id}
              type="button"
              onClick={() => onSelect(option.id)}
              className={`cursor-pointer whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors duration-150 ${
                active
                  ? "border-teal-400/50 bg-teal-500/15 text-teal-200"
                  : "border-white/[0.08] bg-[#14171c] text-[#9aa1ad] hover:border-white/[0.18] hover:text-[#e2e8f0]"
              }`}
            >
              {option.labelFa}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function ImagePromptView() {
  const [subject, setSubject] = useState("");
  const [styleId, setStyleId] = useState(IMAGE_STYLE_PRESETS[0].id);
  const [aspectId, setAspectId] = useState(IMAGE_ASPECT_PRESETS[1].id);
  const [lightingId, setLightingId] = useState(IMAGE_LIGHTING_PRESETS[0].id);
  const [qualityId, setQualityId] = useState(IMAGE_QUALITY_PRESETS[1].id);

  const [enhancedPrompt, setEnhancedPrompt] = useState("");
  const [negativePrompt, setNegativePrompt] = useState(
    "blurry, low resolution, watermark, text, distorted anatomy, extra limbs, oversaturated"
  );
  const [isEnhancing, setIsEnhancing] = useState(false);
  const [enhanceError, setEnhanceError] = useState("");
  const [lastDurationMs, setLastDurationMs] = useState<number | null>(null);
  const [copiedKey, setCopiedKey] = useState<"positive" | "negative" | null>(null);

  const selectedStyle = IMAGE_STYLE_PRESETS.find((o) => o.id === styleId);
  const selectedAspect = IMAGE_ASPECT_PRESETS.find((o) => o.id === aspectId);
  const selectedLighting = IMAGE_LIGHTING_PRESETS.find((o) => o.id === lightingId);
  const selectedQuality = IMAGE_QUALITY_PRESETS.find((o) => o.id === qualityId);

  const instantPrompt = useMemo(() => {
    const parts = [
      subject.trim() || "a serene minimalist architectural courtyard at dusk",
      selectedStyle?.valueEn,
      selectedLighting?.valueEn,
      selectedQuality?.valueEn,
      selectedAspect?.valueEn,
    ].filter(Boolean);
    return parts.join(", ");
  }, [subject, selectedStyle, selectedLighting, selectedQuality, selectedAspect]);

  const activeOutputPrompt = enhancedPrompt || instantPrompt;

  const handleEnhance = async () => {
    const trimmed = subject.trim();
    if (!trimmed || isEnhancing) return;

    setIsEnhancing(true);
    setEnhanceError("");
    const startedAt = performance.now();

    try {
      const response = await fetch("/api/prompt/enhance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subject: trimmed,
          style: selectedStyle?.valueEn,
          aspectRatio: selectedAspect?.id,
          lighting: selectedLighting?.valueEn,
          quality: selectedQuality?.valueEn,
        }),
      });
      const data = (await response.json()) as {
        positivePrompt?: string;
        negativePrompt?: string;
        error?: string;
      };

      if (!response.ok || data.error) {
        setEnhanceError(data.error || "خطا در تولید پرامپت حرفه‌ای.");
      } else {
        setEnhancedPrompt(data.positivePrompt || instantPrompt);
        if (data.negativePrompt) {
          setNegativePrompt(data.negativePrompt);
        }
        setLastDurationMs(performance.now() - startedAt);
      }
    } catch {
      setEnhanceError("ارتباط با سرور برای تولید پرامپت برقرار نشد.");
    } finally {
      setIsEnhancing(false);
    }
  };

  const handleCopy = async (key: "positive" | "negative", text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current));
      }, 1800);
    } catch {
      // clipboard unavailable
    }
  };

  const handleReset = () => {
    setSubject("");
    setEnhancedPrompt("");
    setEnhanceError("");
    setLastDurationMs(null);
  };

  return (
    <div className="chat-scroll min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-6">
      <div className="mx-auto w-full max-w-5xl space-y-6">
        <div className="border-b border-white/[0.08] pb-5">
          <h1 className="text-xl font-semibold tracking-tight text-[#f1f5f9] sm:text-2xl">
            پرامپت عکس (انگلیسی)
          </h1>
          <p className="mt-1.5 text-sm text-[#8b93a1]">
            ایده خود را به فارسی یا انگلیسی بنویسید و با انتخاب تنظیمات آماده، یک پرامپت حرفه‌ای برای FLUX، ComfyUI یا Midjourney بسازید.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <section className="space-y-5 rounded-xl border border-white/[0.08] bg-[#12151a] p-5 lg:col-span-7">
            <label className="block space-y-2">
              <span className="text-xs font-medium text-[#cbd5e1]">
                موضوع و جزئیات تصویر (فارسی یا انگلیسی)
              </span>
              <textarea
                rows={4}
                value={subject}
                onChange={(e) => {
                  setSubject(e.target.value);
                  if (enhancedPrompt) setEnhancedPrompt("");
                }}
                placeholder="مثلاً: یک پرتره نزدیک از یک عکاس جوان در کافه‌ای آرام با باران پشت شیشه..."
                className="chat-scroll w-full rounded-xl border border-white/[0.1] bg-[#0b0d10] p-3.5 text-sm leading-7 text-[#f1f5f9] placeholder:text-[#5c6472] focus:border-teal-400/50 focus:outline-none"
              />
            </label>

            <PresetGroup
              title="سبک تصویر"
              options={IMAGE_STYLE_PRESETS}
              selectedId={styleId}
              onSelect={(id) => {
                setStyleId(id);
                setEnhancedPrompt("");
              }}
            />

            <PresetGroup
              title="نسبت تصویر"
              options={IMAGE_ASPECT_PRESETS}
              selectedId={aspectId}
              onSelect={(id) => {
                setAspectId(id);
                setEnhancedPrompt("");
              }}
            />

            <PresetGroup
              title="نورپردازی"
              options={IMAGE_LIGHTING_PRESETS}
              selectedId={lightingId}
              onSelect={(id) => {
                setLightingId(id);
                setEnhancedPrompt("");
              }}
            />

            <PresetGroup
              title="کیفیت و رندر"
              options={IMAGE_QUALITY_PRESETS}
              selectedId={qualityId}
              onSelect={(id) => {
                setQualityId(id);
                setEnhancedPrompt("");
              }}
            />

            <div className="flex flex-wrap items-center gap-2.5 border-t border-white/[0.06] pt-4">
              <button
                type="button"
                disabled={!subject.trim() || isEnhancing}
                onClick={() => void handleEnhance()}
                className="inline-flex h-10 cursor-pointer items-center gap-2 whitespace-nowrap rounded-xl bg-[#f1f5f9] px-4 text-xs font-semibold text-[#0c0e11] transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-45"
              >
                {isEnhancing ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>در حال ساخت پرامپت حرفه‌ای...</span>
                  </>
                ) : (
                  <>
                    <Wand2 className="h-4 w-4" aria-hidden="true" />
                    <span>ارتقا به انگلیسی حرفه‌ای (Gemini)</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleReset}
                className="inline-flex h-10 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/[0.1] px-3.5 text-xs font-medium text-[#cbd5e1] transition-colors hover:bg-white/[0.05]"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>پاک کردن</span>
              </button>
            </div>

            {enhanceError ? (
              <p className="text-xs text-rose-300">{enhanceError}</p>
            ) : null}
          </section>

          <section className="flex flex-col gap-4 lg:col-span-5">
            <div className="flex flex-col rounded-xl border border-white/[0.08] bg-[#12151a] p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-[#f1f5f9]">
                    پرامپت نهایی (English)
                  </span>
                  {lastDurationMs !== null && enhancedPrompt ? (
                    <span dir="ltr" className="font-mono text-[11px] tabular-nums text-[#7a8290]">
                      {formatSeconds(lastDurationMs)}
                    </span>
                  ) : null}
                </div>

                <button
                  type="button"
                  onClick={() => void handleCopy("positive", activeOutputPrompt)}
                  className={`inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-xs font-medium transition-colors ${
                    copiedKey === "positive"
                      ? "border-teal-400/40 bg-teal-500/15 text-teal-200"
                      : "border-white/[0.1] bg-[#181c23] text-[#e2e8f0] hover:border-white/[0.2]"
                  }`}
                >
                  {copiedKey === "positive" ? (
                    <>
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>کپی شد!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>کپی سریع</span>
                    </>
                  )}
                </button>
              </div>

              <div
                dir="ltr"
                className="min-h-[150px] rounded-lg border border-white/[0.06] bg-[#0a0c0f] p-3.5 font-mono text-[13px] leading-6 text-[#e2e8f0] whitespace-pre-wrap break-words"
              >
                {activeOutputPrompt}
              </div>

              <p className="mt-2.5 text-[11.5px] text-[#7a8290]">
                {enhancedPrompt
                  ? "ساخته‌شده با Gemini و آماده برای استفاده در مدل‌های تولید تصویر."
                  : "پیش‌نمایش فوری بر اساس گزینه‌های انتخاب‌شده. برای ترجمه و غنی‌سازی کامل، دکمه ارتقا را بزنید."}
              </p>
            </div>

            <div className="flex flex-col rounded-xl border border-white/[0.08] bg-[#12151a] p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#cbd5e1]">
                  Negative Prompt
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopy("negative", negativePrompt)}
                  className={`inline-flex h-7 cursor-pointer items-center gap-1 whitespace-nowrap rounded-lg border px-2 text-[11px] font-medium transition-colors ${
                    copiedKey === "negative"
                      ? "border-teal-400/40 bg-teal-500/15 text-teal-200"
                      : "border-white/[0.1] bg-[#181c23] text-[#cbd5e1] hover:border-white/[0.2]"
                  }`}
                >
                  {copiedKey === "negative" ? (
                    <>
                      <Check className="h-3 w-3" aria-hidden="true" />
                      <span>کپی شد!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" aria-hidden="true" />
                      <span>کپی</span>
                    </>
                  )}
                </button>
              </div>
              <div
                dir="ltr"
                className="rounded-lg border border-white/[0.06] bg-[#0a0c0f] p-3 font-mono text-xs leading-6 text-[#9aa1ad]"
              >
                {negativePrompt}
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
