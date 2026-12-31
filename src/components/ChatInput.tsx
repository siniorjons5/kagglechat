import {
  AlertTriangle,
  ArrowUp,
  AudioLines,
  FileSpreadsheet,
  FileText,
  Globe,
  Image as ImageIcon,
  Lightbulb,
  Loader2,
  Paperclip,
  Square,
  X,
} from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type KeyboardEvent,
} from "react";
import { RESPONSE_LENGTH_PRESETS } from "../config/defaults.ts";
import { estimateTokens } from "../hooks/useResponseTimer.ts";
import type { ChatAttachment, ResponseLengthId } from "../types/chat.ts";
import {
  MAX_CHAT_AUDIO_SECONDS,
  SUPPORTED_FILE_ACCEPT,
  formatCharCount,
  formatDurationClock,
  formatFileSize,
  parseAttachmentFile,
} from "../utils/fileParser.ts";
import { transcribeAudioWithWhisper } from "../utils/whisperClient.ts";

interface ChatInputProps {
  isStreaming: boolean;
  enableWebSearch: boolean;
  onToggleWebSearch: () => void;
  enableThinking: boolean;
  onToggleThinking: () => void;
  responseLength: ResponseLengthId;
  onChangeResponseLength: (length: ResponseLengthId) => void;
  maxInputTokens: number;
  whisperBaseUrl: string;
  isExternalServer?: boolean;
  pendingDraft?: { id: number; text: string } | null;
  onConsumeDraft?: () => void;
  onOpenTranscribe: (file?: File) => void;
  onSend: (text: string, attachments?: ChatAttachment[]) => void;
  onStop: () => void;
}

const MAX_TEXTAREA_HEIGHT = 180;
const MAX_DOCUMENT_SIZE_BYTES = 25 * 1024 * 1024;
const MAX_AUDIO_SIZE_BYTES = 100 * 1024 * 1024;
const DEFAULT_IMAGE_PROMPT = "این عکس را بررسی و توضیح بده.";
const DEFAULT_DOC_PROMPT = "محتوای فایل پیوست‌شده را بررسی و خلاصه کن.";

function getFileTypeLabel(file: ChatAttachment): string {
  switch (file.type) {
    case "pdf":
      return "PDF";
    case "docx":
      return "Word";
    case "xlsx":
      return "Excel";
    case "audio":
      return "صوتی";
    case "image":
      return "تصویر";
    default:
      return "متن";
  }
}

export function ChatInput({
  isStreaming,
  enableWebSearch,
  onToggleWebSearch,
  enableThinking,
  onToggleThinking,
  responseLength,
  onChangeResponseLength,
  maxInputTokens,
  whisperBaseUrl,
  isExternalServer,
  pendingDraft,
  onConsumeDraft,
  onOpenTranscribe,
  onSend,
  onStop,
}: ChatInputProps) {
  const [value, setValue] = useState("");
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [isParsingFiles, setIsParsingFiles] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [transcribingId, setTranscribingId] = useState<string | null>(null);
  const [transcribeElapsedSec, setTranscribeElapsedSec] = useState(0);
  const [transcribeSuccessMsg, setTranscribeSuccessMsg] = useState("");

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const transcribeAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, MAX_TEXTAREA_HEIGHT)}px`;
  }, [value]);

  useEffect(() => {
    if (!pendingDraft) return;
    setValue(pendingDraft.text);
    onConsumeDraft?.();
    window.setTimeout(() => {
      textareaRef.current?.focus();
    }, 30);
  }, [pendingDraft, onConsumeDraft]);

  useEffect(() => {
    if (!transcribingId) {
      setTranscribeElapsedSec(0);
      return;
    }
    const started = Date.now();
    const id = window.setInterval(() => {
      setTranscribeElapsedSec(Math.floor((Date.now() - started) / 1000));
    }, 500);
    return () => window.clearInterval(id);
  }, [transcribingId]);

  useEffect(() => {
    return () => {
      transcribeAbortRef.current?.abort();
    };
  }, []);

  const appendFiles = async (files: File[]) => {
    if (files.length === 0) return;

    setUploadError("");
    setTranscribeSuccessMsg("");
    setIsParsingFiles(true);

    const additions: ChatAttachment[] = [];
    const errors: string[] = [];

    try {
      for (const file of files) {
        const isAudio =
          file.type.startsWith("audio/") ||
          /\.(mp3|wav|ogg|m4a|opus|webm|flac|aac)$/i.test(file.name);
        const sizeLimit = isAudio ? MAX_AUDIO_SIZE_BYTES : MAX_DOCUMENT_SIZE_BYTES;

        if (file.size > sizeLimit) {
          errors.push(
            `فایل «${file.name}» بیشتر از ${isAudio ? "۱۰۰" : "۲۵"} مگابایت است.`
          );
          continue;
        }

        const parsed = await parseAttachmentFile(file);
        if (parsed.parseError) {
          errors.push(`خطا در خواندن «${file.name}»: ${parsed.parseError}`);
          continue;
        }

        const id =
          typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

        additions.push({
          id,
          name:
            file.name ||
            (parsed.type === "image" ? `image-${Date.now()}.png` : "file"),
          mimeType:
            file.type ||
            (parsed.type === "image" ? "image/png" : "application/octet-stream"),
          type: parsed.type,
          size: file.size,
          data: parsed.data,
          previewUrl: parsed.previewUrl,
          extractedText: parsed.extractedText,
          extractedImages: parsed.extractedImages,
          pageCount: parsed.pageCount,
          scannedPageCount: parsed.scannedPageCount,
          sheetCount: parsed.sheetCount,
          durationSec: parsed.durationSec,
          audioFile: parsed.type === "audio" ? file : undefined,
        });
      }
    } finally {
      setIsParsingFiles(false);
    }

    if (errors.length > 0) {
      setUploadError(errors.join(" "));
    }
    if (additions.length > 0) {
      setAttachments((prev) => [...prev, ...additions]);
    }
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    await appendFiles(files);
  };

  const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(event.clipboardData?.items ?? []);
    const imageFiles: File[] = [];
    for (const item of items) {
      if (item.kind === "file" && item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) {
          imageFiles.push(file);
        }
      }
    }
    if (imageFiles.length > 0) {
      event.preventDefault();
      void appendFiles(imageFiles);
    }
  };

  const removeAttachment = (id: string) => {
    if (transcribingId === id) {
      transcribeAbortRef.current?.abort();
      transcribeAbortRef.current = null;
      setTranscribingId(null);
    }
    setAttachments((prev) => prev.filter((item) => item.id !== id));
  };

  const handleTranscribeAttachment = async (att: ChatAttachment) => {
    if (!att.audioFile || transcribingId) return;

    setUploadError("");
    setTranscribeSuccessMsg("");

    if (!whisperBaseUrl) {
      setUploadError(
        "آدرس سرور Whisper مشخص نیست. در بخش «تبدیل صوت طولانی» لینک سرور Whisper را تنظیم کنید یا یک سرور متنی فعال انتخاب نمایید."
      );
      return;
    }

    const controller = new AbortController();
    transcribeAbortRef.current = controller;
    setTranscribingId(att.id);

    try {
      const result = await transcribeAudioWithWhisper({
        file: att.audioFile,
        whisperBaseUrl,
        signal: controller.signal,
        timeoutMs: 12 * 60 * 1000,
      });

      if (!result.text) {
        setUploadError("متنی از فایل صوتی استخراج نشد.");
        return;
      }

      setValue((prev) =>
        prev.trim() ? `${prev.trim()}\n${result.text}` : result.text
      );
      setTranscribeSuccessMsg(
        `متن «${att.name}» با موفقیت داخل کادر پیام قرار گرفت${
          typeof result.duration === "number"
            ? ` (${formatDurationClock(result.duration)})`
            : ""
        }.`
      );
      window.setTimeout(() => {
        textareaRef.current?.focus();
      }, 30);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return;
      }
      const message =
        error instanceof Error ? error.message : "خطا در تبدیل ویس به متن.";
      setUploadError(message);
    } finally {
      if (transcribeAbortRef.current === controller) {
        transcribeAbortRef.current = null;
      }
      setTranscribingId(null);
    }
  };

  const cancelTranscription = () => {
    transcribeAbortRef.current?.abort();
    transcribeAbortRef.current = null;
    setTranscribingId(null);
  };

  const nonAudioAttachments = attachments.filter((item) => item.type !== "audio");
  const hasImageAttachments = nonAudioAttachments.some(
    (item) =>
      (item.type === "image" && (item.data || item.previewUrl)) ||
      (item.extractedImages && item.extractedImages.length > 0)
  );
  const hasDocAttachments = nonAudioAttachments.some(
    (item) =>
      (item.extractedText && item.extractedText.trim().length > 0) ||
      (item.extractedImages && item.extractedImages.length > 0)
  );

  const estimatedInputTokens = value.trim() ? estimateTokens(value) : 0;
  const isOverInputLimit =
    maxInputTokens > 0 && estimatedInputTokens > maxInputTokens;

  const submit = () => {
    const trimmed = value.trim();
    if (
      (!trimmed && !hasImageAttachments && !hasDocAttachments) ||
      isStreaming ||
      isParsingFiles
    ) {
      return;
    }
    if (isOverInputLimit) {
      setUploadError(
        `طول پیام ورودی (~${estimatedInputTokens} tok) از سقف تعیین‌شده (${maxInputTokens} tok) بیشتر است.`
      );
      return;
    }

    const textToSend =
      trimmed || (hasDocAttachments ? DEFAULT_DOC_PROMPT : DEFAULT_IMAGE_PROMPT);
    onSend(
      textToSend,
      nonAudioAttachments.length > 0 ? nonAudioAttachments : undefined
    );
    setValue("");
    setAttachments([]);
    setUploadError("");
    setTranscribeSuccessMsg("");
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

  const canSend =
    (value.trim().length > 0 || hasImageAttachments || hasDocAttachments) &&
    !isStreaming &&
    !isParsingFiles &&
    !isOverInputLimit;

  return (
    <div className="shrink-0 bg-gradient-to-t from-[#0c0e11] via-[#0c0e11] to-transparent px-4 pb-4 pt-2 sm:px-6 sm:pb-5">
      <div className="mx-auto w-full max-w-3xl">
        <div className="flex flex-col rounded-2xl border border-white/[0.1] bg-[#14171c] p-2.5 transition-colors duration-150 focus-within:border-white/[0.22]">
          {attachments.length > 0 || isParsingFiles ? (
            <div className="mb-2 flex flex-col gap-2 border-b border-white/[0.06] pb-2.5">
              {isParsingFiles ? (
                <div className="flex items-center gap-2 rounded-xl border border-white/[0.08] bg-[#1a1f27] px-3 py-2 text-xs text-teal-200">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  <span>در حال خواندن و پردازش فایل...</span>
                </div>
              ) : null}

              <div className="flex flex-wrap gap-2">
                {attachments.map((file) => {
                  const isLongAudio =
                    file.type === "audio" &&
                    typeof file.durationSec === "number" &&
                    file.durationSec > MAX_CHAT_AUDIO_SECONDS;
                  const isTranscribingThis = transcribingId === file.id;

                  return (
                    <div
                      key={file.id}
                      className={`flex flex-col gap-1.5 rounded-xl border px-2.5 py-2 text-xs ${
                        isLongAudio
                          ? "w-full border-amber-400/35 bg-amber-500/10 text-amber-100"
                          : file.type === "audio"
                            ? "w-full border-sky-400/25 bg-[#19202a] text-[#e2e8f0]"
                            : "border-white/[0.08] bg-[#1a1f27] text-[#e2e8f0]"
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        {file.type === "image" && file.previewUrl ? (
                          <img
                            src={file.previewUrl}
                            alt={file.name}
                            className="h-12 w-12 shrink-0 rounded-lg border border-white/[0.08] object-cover"
                          />
                        ) : file.type === "image" ? (
                          <ImageIcon
                            className="h-4 w-4 shrink-0 text-teal-300"
                            aria-hidden="true"
                          />
                        ) : file.type === "xlsx" ? (
                          <FileSpreadsheet
                            className="h-4 w-4 shrink-0 text-emerald-300"
                            aria-hidden="true"
                          />
                        ) : file.type === "audio" ? (
                          <AudioLines
                            className={`h-4 w-4 shrink-0 ${
                              isLongAudio ? "text-amber-300" : "text-sky-300"
                            }`}
                            aria-hidden="true"
                          />
                        ) : (
                          <FileText
                            className={`h-4 w-4 shrink-0 ${
                              file.type === "pdf"
                                ? "text-rose-300"
                                : file.type === "docx"
                                  ? "text-blue-300"
                                  : "text-[#9aa1ad]"
                            }`}
                            aria-hidden="true"
                          />
                        )}

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="max-w-[190px] truncate font-medium">
                              {file.name}
                            </span>
                            <span className="shrink-0 rounded bg-white/[0.08] px-1.5 py-0.5 text-[10px] text-[#cbd5e1]">
                              {getFileTypeLabel(file)}
                            </span>
                          </div>

                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10.5px] text-[#8b93a1]">
                            {typeof file.size === "number" ? (
                              <span dir="ltr">{formatFileSize(file.size)}</span>
                            ) : null}

                            {file.type === "audio" &&
                            typeof file.durationSec === "number" &&
                            file.durationSec > 0 ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <span dir="ltr" className="font-mono tabular-nums">
                                  {formatDurationClock(file.durationSec)}
                                </span>
                              </>
                            ) : null}

                            {file.extractedText ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>
                                  {formatCharCount(file.extractedText.length)}
                                </span>
                              </>
                            ) : null}

                            {file.type === "pdf" && file.pageCount ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{file.pageCount} صفحه</span>
                              </>
                            ) : null}

                            {file.scannedPageCount ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-teal-300/90">
                                  {file.scannedPageCount} صفحه تصویری
                                </span>
                              </>
                            ) : null}

                            {file.type === "xlsx" && file.sheetCount ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{file.sheetCount} شیت</span>
                              </>
                            ) : null}
                          </div>
                        </div>

                        {file.type === "audio" && !isLongAudio ? (
                          isTranscribingThis ? (
                            <button
                              type="button"
                              onClick={cancelTranscription}
                              className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-rose-400/35 bg-rose-500/15 px-2.5 text-[11px] font-medium text-rose-200 hover:bg-rose-500/25"
                            >
                              <Loader2
                                className="h-3 w-3 animate-spin"
                                aria-hidden="true"
                              />
                              <span dir="ltr" className="font-mono tabular-nums">
                                {formatDurationClock(transcribeElapsedSec)}
                              </span>
                              <span>لغو</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void handleTranscribeAttachment(file)}
                              disabled={Boolean(transcribingId)}
                              className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-teal-400/40 bg-teal-500/15 px-2.5 text-[11px] font-medium text-teal-200 transition-colors hover:bg-teal-500/25 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              <AudioLines className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>تبدیل به متن (Transcribe)</span>
                            </button>
                          )
                        ) : null}

                        <button
                          type="button"
                          onClick={() => removeAttachment(file.id)}
                          className="ms-0.5 shrink-0 cursor-pointer rounded-md p-1 text-[#7a8290] hover:bg-white/[0.08] hover:text-white"
                          aria-label={`حذف ${file.name}`}
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>

                      {isLongAudio ? (
                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-amber-400/20 pt-2">
                          <span className="flex items-center gap-1.5 text-[11.5px] leading-5 text-amber-100">
                            <AlertTriangle
                              className="h-3.5 w-3.5 shrink-0 text-amber-300"
                              aria-hidden="true"
                            />
                            این فایل بیش از ۱۰ دقیقه است؛ برای جلوگیری از تایم‌اوت،
                            لطفاً از بخش تبدیل صوت طولانی استفاده کنید.
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              const audioFile = file.audioFile;
                              removeAttachment(file.id);
                              onOpenTranscribe(audioFile);
                            }}
                            className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-amber-300/40 bg-amber-400/15 px-2.5 text-[11px] font-medium text-amber-100 hover:bg-amber-400/25"
                          >
                            <AudioLines className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>انتقال به تبدیل صوت طولانی</span>
                          </button>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}

          <div className="flex items-end gap-2.5">
            <textarea
              ref={textareaRef}
              rows={1}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={handleKeyDown}
              onPaste={handlePaste}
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
                <ArrowUp
                  className="h-4.5 w-4.5"
                  strokeWidth={2.2}
                  aria-hidden="true"
                />
              </button>
            )}
          </div>

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <input
                ref={imageInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                multiple
                onChange={(e) => void handleFileChange(e)}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => imageInputRef.current?.click()}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium text-[#9aa1ad] transition-colors hover:bg-white/[0.06] hover:text-[#f1f5f9]"
                title="پیوست عکس (PNG، JPG، WebP، GIF) یا Ctrl+V"
              >
                <ImageIcon
                  className="h-3.5 w-3.5 text-teal-300/90"
                  aria-hidden="true"
                />
                <span>عکس</span>
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept={SUPPORTED_FILE_ACCEPT}
                multiple
                onChange={(e) => void handleFileChange(e)}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium text-[#9aa1ad] transition-colors hover:bg-white/[0.06] hover:text-[#f1f5f9]"
                title="پیوست فایل (PDF، Word، Excel، متن، کد، عکس، ویس)"
              >
                <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />
                <span>پیوست فایل</span>
              </button>

              <button
                type="button"
                onClick={onToggleWebSearch}
                aria-pressed={enableWebSearch}
                className={`inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-xs font-medium transition-colors ${
                  enableWebSearch
                    ? isExternalServer
                      ? "border-amber-400/40 bg-amber-500/15 text-amber-200"
                      : "border-teal-400/40 bg-teal-500/15 text-teal-200"
                    : "border-transparent text-[#9aa1ad] hover:bg-white/[0.06] hover:text-[#f1f5f9]"
                }`}
                title={
                  isExternalServer
                    ? "جستجوی زنده وب فقط روی سرور داخلی Gemini فعال است (سرور خارجی ابزار وب ندارد)"
                    : "فعال/غیرفعال کردن حالت جستجوی وب"
                }
              >
                <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                <span>جستجوی وب</span>
              </button>

              <button
                type="button"
                onClick={onToggleThinking}
                aria-pressed={enableThinking}
                className={`inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-xs font-medium transition-colors ${
                  enableThinking
                    ? "border-teal-400/40 bg-teal-500/15 text-teal-200"
                    : "border-transparent text-[#9aa1ad] hover:bg-white/[0.06] hover:text-[#f1f5f9]"
                }`}
                title="فعال/غیرفعال کردن فکر کردن مدل (پیش‌فرض خاموش)"
              >
                <Lightbulb className="h-3.5 w-3.5" aria-hidden="true" />
                <span>فکر کردن</span>
              </button>
              <select
                value={responseLength}
                onChange={(e) =>
                  onChangeResponseLength(e.target.value as ResponseLengthId)
                }
                aria-label="طول پاسخ"
                title="تعیین طول پاسخ مدل"
                className="h-8 cursor-pointer rounded-lg border border-white/[0.08] bg-[#1a1f27] px-2 text-xs font-medium text-[#cbd5e1] focus:border-teal-400/50 focus:outline-none"
              >
                {RESPONSE_LENGTH_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id} className="bg-[#12151a]">
                    طول: {preset.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2 text-[11px] text-[#7a8290]">
              {maxInputTokens > 0 ? (
                <span
                  dir="ltr"
                  className={`font-mono tabular-nums ${
                    isOverInputLimit ? "text-rose-300" : "text-[#8b93a1]"
                  }`}
                  title="تخمین توکن ورودی در برابر سقف ورودی"
                >
                  ~{estimatedInputTokens}/{maxInputTokens} tok
                </span>
              ) : null}

              {attachments.length > 0 || enableWebSearch || enableThinking ? (
                <span className={enableWebSearch && isExternalServer ? "text-amber-300/90" : ""}>
                  {[
                    enableThinking ? "فکر کردن فعال" : null,
                    enableWebSearch
                      ? isExternalServer
                        ? "جستجوی وب فقط روی Gemini فعال است"
                        : "جستجوی وب فعال"
                      : null,
                    attachments.length > 0
                      ? `${attachments.length} فایل پیوست‌شده`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              ) : null}
            </div>
          </div>
        </div>

        {uploadError ? (
          <p className="mt-1.5 whitespace-pre-wrap text-center text-xs text-rose-300">
            {uploadError}
          </p>
        ) : transcribeSuccessMsg ? (
          <p className="mt-1.5 text-center text-xs text-teal-300">
            {transcribeSuccessMsg}
          </p>
        ) : (
          <div className="mt-2 flex flex-wrap items-center justify-center gap-2 text-[11.5px] text-[#666e7d]">
            <span>ارسال با Enter</span>
            <span aria-hidden="true">·</span>
            <span>خط جدید با Shift+Enter</span>
            <span aria-hidden="true">·</span>
            <span>چسباندن عکس با Ctrl+V</span>
          </div>
        )}
      </div>
    </div>
  );
}
