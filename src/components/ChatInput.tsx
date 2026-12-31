import {
  ArrowUp,
  FileText,
  Globe,
  Image as ImageIcon,
  Lightbulb,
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

interface ChatInputProps {
  isStreaming: boolean;
  enableWebSearch: boolean;
  onToggleWebSearch: () => void;
  enableThinking: boolean;
  onToggleThinking: () => void;
  responseLength: ResponseLengthId;
  onChangeResponseLength: (length: ResponseLengthId) => void;
  maxInputTokens: number;
  onSend: (text: string, attachments?: ChatAttachment[]) => void;
  onStop: () => void;
}

const MAX_TEXTAREA_HEIGHT = 180;
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;
const DEFAULT_IMAGE_PROMPT = "این عکس را بررسی و توضیح بده.";

function classifyAttachment(file: File): "image" | "pdf" | "text" {
  if (file.type.startsWith("image/")) return "image";
  if (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) {
    return "pdf";
  }
  return "text";
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function readFileAsDataUrl(file: File): Promise<string | undefined> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve(typeof reader.result === "string" ? reader.result : undefined);
    reader.onerror = () => resolve(undefined);
    reader.readAsDataURL(file);
  });
}

function stripDataUrlPrefix(dataUrl: string): string {
  const commaIdx = dataUrl.indexOf(",");
  return commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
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
  onSend,
  onStop,
}: ChatInputProps) {
  const [value, setValue] = useState("");
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [uploadError, setUploadError] = useState("");

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, MAX_TEXTAREA_HEIGHT)}px`;
  }, [value]);

  const appendFiles = async (files: File[]) => {
    if (files.length === 0) return;

    setUploadError("");
    const additions: ChatAttachment[] = [];

    for (const file of files) {
      if (file.size > MAX_FILE_SIZE_BYTES) {
        setUploadError(`فایل «${file.name}» بیشتر از ۱۰ مگابایت است.`);
        continue;
      }

      const type = classifyAttachment(file);
      const id =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

      let previewUrl: string | undefined;
      let data: string | undefined;
      if (type === "image") {
        previewUrl = await readFileAsDataUrl(file);
        if (previewUrl) {
          data = stripDataUrlPrefix(previewUrl);
        }
      }

      additions.push({
        id,
        name: file.name || (type === "image" ? `image-${Date.now()}.png` : "file"),
        mimeType: file.type || (type === "image" ? "image/png" : "application/octet-stream"),
        type,
        size: file.size,
        data,
        previewUrl,
      });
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
    setAttachments((prev) => prev.filter((item) => item.id !== id));
  };

  const hasImageAttachments = attachments.some((item) => item.type === "image" && (item.data || item.previewUrl));
  const estimatedInputTokens = value.trim() ? estimateTokens(value) : 0;
  const isOverInputLimit =
    maxInputTokens > 0 && estimatedInputTokens > maxInputTokens;

  const submit = () => {
    const trimmed = value.trim();
    if ((!trimmed && !hasImageAttachments) || isStreaming) return;
    if (isOverInputLimit) {
      setUploadError(
        `طول پیام ورودی (~${estimatedInputTokens} tok) از سقف تعیین‌شده (${maxInputTokens} tok) بیشتر است.`
      );
      return;
    }
    const textToSend = trimmed || DEFAULT_IMAGE_PROMPT;
    onSend(textToSend, attachments.length > 0 ? attachments : undefined);
    setValue("");
    setAttachments([]);
    setUploadError("");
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

  const canSend = (value.trim().length > 0 || hasImageAttachments) && !isStreaming && !isOverInputLimit;

  return (
    <div className="shrink-0 bg-gradient-to-t from-[#0c0e11] via-[#0c0e11] to-transparent px-4 pb-4 pt-2 sm:px-6 sm:pb-5">
      <div className="mx-auto w-full max-w-3xl">
        <div className="flex flex-col rounded-2xl border border-white/[0.1] bg-[#14171c] p-2.5 transition-colors duration-150 focus-within:border-white/[0.22]">
          {attachments.length > 0 ? (
            <div className="mb-2 flex flex-wrap gap-2 border-b border-white/[0.06] pb-2.5">
              {attachments.map((file) => (
                <div
                  key={file.id}
                  className="flex items-center gap-2 rounded-xl border border-white/[0.08] bg-[#1a1f27] py-1.5 pe-2 ps-2.5 text-xs text-[#e2e8f0]"
                >
                  {file.type === "image" && file.previewUrl ? (
                    <img
                      src={file.previewUrl}
                      alt={file.name}
                      className="h-12 w-12 shrink-0 rounded-lg border border-white/[0.08] object-cover"
                    />
                  ) : file.type === "image" ? (
                    <ImageIcon className="h-4 w-4 shrink-0 text-teal-300" aria-hidden="true" />
                  ) : (
                    <FileText className="h-4 w-4 shrink-0 text-[#9aa1ad]" aria-hidden="true" />
                  )}

                  <div className="min-w-0">
                    <div className="max-w-[150px] truncate font-medium">
                      {file.name}
                    </div>
                    {typeof file.size === "number" ? (
                      <div dir="ltr" className="text-[10px] text-[#7a8290]">
                        {formatFileSize(file.size)}
                      </div>
                    ) : null}
                  </div>

                  <button
                    type="button"
                    onClick={() => removeAttachment(file.id)}
                    className="ms-1 cursor-pointer rounded-md p-0.5 text-[#7a8290] hover:bg-white/[0.08] hover:text-white"
                    aria-label={`حذف ${file.name}`}
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              ))}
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
                <ArrowUp className="h-4.5 w-4.5" strokeWidth={2.2} aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2">
            <div className="flex items-center gap-1.5">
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
                <ImageIcon className="h-3.5 w-3.5 text-teal-300/90" aria-hidden="true" />
                <span>عکس</span>
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,.pdf,.txt,.md,.csv,.json"
                multiple
                onChange={(e) => void handleFileChange(e)}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium text-[#9aa1ad] transition-colors hover:bg-white/[0.06] hover:text-[#f1f5f9]"
                title="پیوست فایل (PDF، متن، عکس)"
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
                    ? "border-teal-400/40 bg-teal-500/15 text-teal-200"
                    : "border-transparent text-[#9aa1ad] hover:bg-white/[0.06] hover:text-[#f1f5f9]"
                }`}
                title="فعال/غیرفعال کردن حالت جستجوی وب"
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
                <span>
                  {[
                    enableThinking ? "فکر کردن فعال" : null,
                    enableWebSearch ? "جستجوی وب فعال" : null,
                    attachments.length > 0 ? "فایل پیوست‌شده" : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              ) : null}
            </div>
          </div>
        </div>

        {uploadError ? (
          <p className="mt-1.5 text-center text-xs text-rose-300">{uploadError}</p>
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
