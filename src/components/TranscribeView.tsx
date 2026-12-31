import {
  AlertCircle,
  AudioLines,
  Check,
  Copy,
  Download,
  Loader2,
  MessageSquarePlus,
  Trash2,
  UploadCloud,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from "react";
import {
  formatDurationClock,
  formatFileSize,
  getAudioDuration,
} from "../utils/fileParser.ts";
import {
  resolveWhisperBaseUrl,
  transcribeAudioWithWhisper,
} from "../utils/whisperClient.ts";

interface TranscribeViewProps {
  whisperUrl: string;
  onChangeWhisperUrl: (url: string) => void;
  fallbackServerEndpoint?: string;
  initialFile?: File | null;
  onConsumeInitialFile?: () => void;
  onSendToNewChat: (transcript: string, sourceFileName?: string) => void;
}

const AUDIO_ACCEPT = "audio/*,.mp3,.wav,.ogg,.m4a,.opus,.webm,.flac,.aac";

export function TranscribeView({
  whisperUrl,
  onChangeWhisperUrl,
  fallbackServerEndpoint,
  initialFile,
  onConsumeInitialFile,
  onSendToNewChat,
}: TranscribeViewProps) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [audioObjectUrl, setAudioObjectUrl] = useState<string>("");
  const [durationSec, setDurationSec] = useState<number>(0);
  const [isDragging, setIsDragging] = useState(false);

  const [isProcessing, setIsProcessing] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [errorMessage, setErrorMessage] = useState("");
  const [transcript, setTranscript] = useState("");
  const [serverDurationSec, setServerDurationSec] = useState<number | undefined>(
    undefined
  );
  const [copied, setCopied] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const effectiveBaseUrl = useMemo(
    () => resolveWhisperBaseUrl(whisperUrl, fallbackServerEndpoint),
    [whisperUrl, fallbackServerEndpoint]
  );

  const isNgrok = /ngrok/i.test(effectiveBaseUrl);

  const loadAudioFile = useCallback(async (file: File) => {
    setErrorMessage("");
    setTranscript("");
    setServerDurationSec(undefined);
    setSelectedFile(file);
    setDurationSec(0);

    const dur = await getAudioDuration(file);
    setDurationSec(dur);
  }, []);

  useEffect(() => {
    if (!selectedFile) {
      setAudioObjectUrl("");
      return;
    }
    const url = URL.createObjectURL(selectedFile);
    setAudioObjectUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [selectedFile]);

  useEffect(() => {
    if (!initialFile) return;
    void loadAudioFile(initialFile);
    onConsumeInitialFile?.();
  }, [initialFile, loadAudioFile, onConsumeInitialFile]);

  useEffect(() => {
    if (!isProcessing) {
      setElapsedSec(0);
      return;
    }
    const started = Date.now();
    const id = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - started) / 1000));
    }, 500);
    return () => window.clearInterval(id);
  }, [isProcessing]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    void loadAudioFile(file);
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (!file) return;
    void loadAudioFile(file);
  };

  const handleRemoveFile = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsProcessing(false);
    setSelectedFile(null);
    setDurationSec(0);
    setErrorMessage("");
  };

  const handleStartTranscribe = async () => {
    if (!selectedFile || isProcessing) return;

    setErrorMessage("");
    setServerDurationSec(undefined);

    if (!effectiveBaseUrl) {
      setErrorMessage(
        "آدرس سرور Whisper مشخص نشده است. لطفاً لینک سرور Whisper (مثلاً trycloudflare.com) را در کادر بالا وارد کنید یا یک سرور متنی فعال انتخاب نمایید."
      );
      return;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setIsProcessing(true);

    try {
      const result = await transcribeAudioWithWhisper({
        file: selectedFile,
        whisperBaseUrl: effectiveBaseUrl,
        signal: controller.signal,
        timeoutMs: 0, // No forced client timeout for long recordings
      });
      setTranscript(result.text);
      setServerDurationSec(result.duration);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return;
      }
      const msg =
        error instanceof Error
          ? error.message
          : "خطای نامشخص در ارتباط با سرور Whisper.";
      setErrorMessage(msg);
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setIsProcessing(false);
    }
  };

  const handleCancel = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsProcessing(false);
  };

  const handleCopy = async () => {
    if (!transcript.trim()) return;
    try {
      await navigator.clipboard.writeText(transcript);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  const handleDownloadTxt = () => {
    if (!transcript.trim()) return;
    const baseName = selectedFile?.name
      ? selectedFile.name.replace(/\.[^.]+$/, "")
      : `transcript-${Date.now()}`;
    const blob = new Blob([transcript], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${baseName}.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="chat-scroll flex-1 overflow-y-auto px-4 py-6 sm:px-6">
      <div className="mx-auto w-full max-w-3xl space-y-5">
        {/* Header */}
        <div className="space-y-1">
          <h1 className="text-lg font-semibold text-[#f1f5f9]">
            تبدیل صوت طولانی به متن (Whisper)
          </h1>
          <p className="text-sm leading-6 text-[#8b93a1]">
            فایل‌های صوتی طولانی (پادکست، جلسه یا ویس بیش از ۱۰ دقیقه) را بدون
            محدودیت تایم‌اوت چت به متن فارسی تبدیل کرده و برای خلاصه‌سازی به چت
            جدید بفرستید.
          </p>
        </div>

        {/* Whisper Server Config */}
        <section className="rounded-2xl border border-white/[0.08] bg-[#12151a] p-4 sm:p-5">
          <label
            htmlFor="whisper-endpoint-input"
            className="mb-1.5 block text-xs font-medium text-[#cbd5e1]"
          >
            آدرس سرور Whisper
          </label>
          <input
            id="whisper-endpoint-input"
            type="url"
            dir="ltr"
            value={whisperUrl}
            onChange={(e) => onChangeWhisperUrl(e.target.value)}
            placeholder="https://xxxx-xx-xx.trycloudflare.com"
            className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#0c0e11] px-3 font-mono text-xs text-[#f1f5f9] placeholder:text-[#555e6d] focus:border-teal-400/50 focus:outline-none"
          />
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[#7a8290]">
            <span>
              {whisperUrl.trim()
                ? "ذخیره‌شده در حافظه مرورگر (localStorage)"
                : fallbackServerEndpoint
                  ? "در صورت خالی بودن، از آدرس سرور متنی فعال استفاده می‌شود."
                  : "لینک دوم trycloudflare.com یا ngrok مربوط به Whisper را وارد کنید."}
            </span>
            {effectiveBaseUrl ? (
              <span
                dir="ltr"
                className="max-w-full truncate rounded-md bg-white/[0.04] px-2 py-0.5 font-mono text-[10.5px] text-[#9aa1ad]"
              >
                POST {effectiveBaseUrl}/transcribe
                {isNgrok ? " (+ngrok header)" : ""}
              </span>
            ) : null}
          </div>
        </section>

        {/* Upload / Drag & Drop Zone */}
        <section className="rounded-2xl border border-white/[0.08] bg-[#12151a] p-4 sm:p-5">
          <input
            ref={fileInputRef}
            type="file"
            accept={AUDIO_ACCEPT}
            onChange={handleFileChange}
            className="hidden"
          />

          <div
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-4 py-8 text-center transition-colors ${
              isDragging
                ? "border-teal-400 bg-teal-500/10"
                : "border-white/[0.14] bg-[#0c0e11]/60 hover:border-white/[0.26] hover:bg-[#14171c]"
            }`}
          >
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-white/[0.08] bg-[#14171c] text-teal-300">
              <UploadCloud className="h-5 w-5" aria-hidden="true" />
            </div>
            <p className="text-sm font-medium text-[#e2e8f0]">
              فایل صوتی را اینجا بکشید و رها کنید یا کلیک کنید
            </p>
            <p className="mt-1 text-xs text-[#7a8290]">
              پشتیبانی از MP3، WAV، OGG، M4A، OPUS، WebM و FLAC
            </p>
          </div>

          {/* Selected Audio Details + Player */}
          {selectedFile ? (
            <div className="mt-4 space-y-3 rounded-xl border border-white/[0.08] bg-[#14171c] p-3.5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sky-500/15 text-sky-300">
                    <AudioLines className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-[#f1f5f9]">
                      {selectedFile.name}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[#8b93a1]">
                      <span dir="ltr">{formatFileSize(selectedFile.size)}</span>
                      <span aria-hidden="true">·</span>
                      <span dir="ltr" className="font-mono tabular-nums">
                        {durationSec > 0
                          ? formatDurationClock(durationSec)
                          : "در حال محاسبه مدت..."}
                      </span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleRemoveFile}
                  className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-lg px-2 text-xs text-[#8b93a1] transition-colors hover:bg-white/[0.06] hover:text-rose-300"
                  aria-label="حذف فایل صوتی"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>حذف</span>
                </button>
              </div>

              {audioObjectUrl ? (
                <audio
                  controls
                  src={audioObjectUrl}
                  className="h-10 w-full rounded-lg"
                />
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
                <div className="text-xs text-[#7a8290]">
                  {isProcessing ? (
                    <span className="inline-flex items-center gap-2 text-teal-300">
                      <Loader2
                        className="h-3.5 w-3.5 animate-spin"
                        aria-hidden="true"
                      />
                      <span>در حال تبدیل صوت به متن...</span>
                      <span dir="ltr" className="font-mono tabular-nums">
                        {formatDurationClock(elapsedSec)}
                      </span>
                    </span>
                  ) : (
                    <span>آماده ارسال به سرور Whisper</span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {isProcessing ? (
                    <button
                      type="button"
                      onClick={handleCancel}
                      className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-rose-400/35 bg-rose-500/15 px-4 text-xs font-medium text-rose-200 transition-colors hover:bg-rose-500/25"
                    >
                      لغو پردازش
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleStartTranscribe()}
                      className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl bg-teal-400 px-4 text-xs font-semibold text-[#0c0e11] transition-colors hover:bg-teal-300"
                    >
                      <AudioLines className="h-4 w-4" aria-hidden="true" />
                      <span>شروع تبدیل به متن</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : null}

          {/* Error Banner */}
          {errorMessage ? (
            <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-950/35 px-3.5 py-3 text-xs leading-6 text-rose-200">
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0 text-rose-400"
                aria-hidden="true"
              />
              <p className="whitespace-pre-wrap break-words">{errorMessage}</p>
            </div>
          ) : null}
        </section>

        {/* Transcript Output */}
        <section className="rounded-2xl border border-white/[0.08] bg-[#12151a] p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-medium text-[#e2e8f0]">
                متن استخراج‌شده
              </h2>
              {typeof serverDurationSec === "number" ? (
                <span
                  dir="ltr"
                  className="rounded-md bg-white/[0.05] px-2 py-0.5 font-mono text-[11px] tabular-nums text-[#8b93a1]"
                >
                  {formatDurationClock(serverDurationSec)}
                </span>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopy()}
                disabled={!transcript.trim()}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#14171c] px-2.5 text-xs font-medium text-[#cbd5e1] transition-colors hover:bg-[#1b1f26] disabled:cursor-not-allowed disabled:opacity-40"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-teal-300" aria-hidden="true" />
                    <span className="text-teal-300">کپی شد</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>کپی متن</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleDownloadTxt}
                disabled={!transcript.trim()}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#14171c] px-2.5 text-xs font-medium text-[#cbd5e1] transition-colors hover:bg-[#1b1f26] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>دانلود فایل TXT</span>
              </button>

              <button
                type="button"
                onClick={() => onSendToNewChat(transcript, selectedFile?.name)}
                disabled={!transcript.trim()}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-teal-400/40 bg-teal-500/15 px-3 text-xs font-medium text-teal-200 transition-colors hover:bg-teal-500/25 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>ارسال به چت جدید</span>
              </button>
            </div>
          </div>

          <textarea
            dir="rtl"
            value={transcript}
            onChange={(e) => setTranscript(e.target.value)}
            placeholder="پس از اتمام تبدیل صوت، متن نهایی اینجا نمایش داده می‌شود و قابل ویرایش است..."
            aria-label="متن استخراج‌شده از فایل صوتی"
            className="chat-scroll min-h-[220px] w-full resize-y rounded-xl border border-white/[0.08] bg-[#0c0e11] p-3.5 text-[14.5px] leading-8 text-[#f1f5f9] placeholder:text-[#555e6d] focus:border-teal-400/40 focus:outline-none"
          />
        </section>
      </div>
    </div>
  );
}
