import * as pdfjsLib from "pdfjs-dist";
import pdfjsWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import mammoth from "mammoth";
import * as XLSX from "xlsx";
import type { ChatAttachment, ExtractedPageImage } from "../types/chat.ts";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;

export const SUPPORTED_FILE_ACCEPT =
  ".pdf,.docx,.xlsx,.xls,.csv,.txt,.md,.json,.py,.js,.ts,.png,.jpg,.jpeg,.webp,audio/*,.mp3,.wav,.ogg,.m4a,.opus,.webm";

export const MAX_CHAT_AUDIO_SECONDS = 600; // 10 minutes
const MAX_SCANNED_PDF_PAGES = 12;
const SCANNED_PAGE_TEXT_THRESHOLD = 30;
const PDF_RENDER_MAX_DIMENSION = 1400;

export interface ParsedFileResult {
  type: ChatAttachment["type"];
  mimeType?: string;
  extractedText?: string;
  extractedImages?: ExtractedPageImage[];
  data?: string;
  previewUrl?: string;
  pageCount?: number;
  scannedPageCount?: number;
  sheetCount?: number;
  durationSec?: number;
  parseError?: string;
}

const TEXT_EXTENSIONS = new Set([
  "txt",
  "md",
  "markdown",
  "json",
  "py",
  "js",
  "mjs",
  "cjs",
  "ts",
  "tsx",
  "jsx",
  "csv",
  "tsv",
  "xml",
  "yaml",
  "yml",
  "ini",
  "log",
  "sql",
  "html",
  "css",
]);

const AUDIO_EXTENSIONS = new Set([
  "mp3",
  "wav",
  "ogg",
  "m4a",
  "opus",
  "webm",
  "flac",
  "aac",
  "wma",
]);

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "webp", "gif", "bmp"]);

function getExtension(filename: string): string {
  const parts = filename.toLowerCase().split(".");
  return parts.length > 1 ? parts.pop() || "" : "";
}

export function classifyFile(file: File): ChatAttachment["type"] {
  const mime = (file.type || "").toLowerCase();
  const ext = getExtension(file.name);

  if (mime.startsWith("image/") || IMAGE_EXTENSIONS.has(ext)) {
    return "image";
  }
  if (mime.startsWith("audio/") || AUDIO_EXTENSIONS.has(ext)) {
    return "audio";
  }
  if (mime === "application/pdf" || ext === "pdf") {
    return "pdf";
  }
  if (
    ext === "docx" ||
    mime ===
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ) {
    return "docx";
  }
  if (
    ext === "xlsx" ||
    ext === "xls" ||
    mime ===
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" ||
    mime === "application/vnd.ms-excel"
  ) {
    return "xlsx";
  }
  if (mime.startsWith("text/") || TEXT_EXTENSIONS.has(ext)) {
    return "text";
  }
  return "text";
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatCharCount(count: number): string {
  if (count >= 1000) {
    return `${(count / 1000).toFixed(count >= 10000 ? 0 : 1)}K کاراکتر`;
  }
  return `${count} کاراکتر`;
}

export function formatDurationClock(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) {
    return "00:00";
  }
  const rounded = Math.round(totalSeconds);
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const seconds = rounded % 60;
  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");
  if (hours > 0) {
    return `${hours}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

export function readFileAsDataUrl(file: File): Promise<string | undefined> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve(typeof reader.result === "string" ? reader.result : undefined);
    reader.onerror = () => resolve(undefined);
    reader.readAsDataURL(file);
  });
}

export function stripDataUrlPrefix(dataUrl: string): string {
  const commaIdx = dataUrl.indexOf(",");
  return commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
}

export function readFileAsTextUtf8(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () =>
      reject(new Error(`خطا در خواندن فایل متنی «${file.name}»`));
    reader.readAsText(file, "UTF-8");
  });
}

/**
 * Reads audio duration using HTML5 Audio metadata first, falling back to
 * Web Audio API decodeAudioData for formats like webm/opus where duration may
 * initially report Infinity or NaN.
 */
export async function getAudioDuration(file: File): Promise<number> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const metaDuration = await new Promise<number>((resolve) => {
      const audio = new Audio();
      audio.preload = "metadata";

      const cleanup = () => {
        audio.onloadedmetadata = null;
        audio.onerror = null;
        audio.src = "";
      };

      const timeoutId = window.setTimeout(() => {
        cleanup();
        resolve(0);
      }, 6000);

      audio.onloadedmetadata = () => {
        window.clearTimeout(timeoutId);
        const dur = audio.duration;
        cleanup();
        resolve(Number.isFinite(dur) && dur > 0 ? dur : 0);
      };

      audio.onerror = () => {
        window.clearTimeout(timeoutId);
        cleanup();
        resolve(0);
      };

      audio.src = objectUrl;
    });

    if (metaDuration > 0) {
      return metaDuration;
    }
  } finally {
    URL.revokeObjectURL(objectUrl);
  }

  // Fallback for webm/opus chunks whose headers omit duration
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (AudioCtx && file.size <= 40 * 1024 * 1024) {
      const buffer = await file.arrayBuffer();
      const ctx = new AudioCtx();
      try {
        const decoded = await ctx.decodeAudioData(buffer.slice(0));
        return Number.isFinite(decoded.duration) && decoded.duration > 0
          ? decoded.duration
          : 0;
      } finally {
        await ctx.close().catch(() => {});
      }
    }
  } catch {
    // ignore decode fallback failure
  }

  return 0;
}

async function parseDocxFile(file: File): Promise<ParsedFileResult> {
  const arrayBuffer = await file.arrayBuffer();
  const result = await mammoth.extractRawText({ arrayBuffer });
  const text = (result.value || "").replace(/\n{3,}/g, "\n\n").trim();
  return {
    type: "docx",
    extractedText: text,
  };
}

async function parseExcelFile(file: File): Promise<ParsedFileResult> {
  const arrayBuffer = await file.arrayBuffer();
  const workbook = XLSX.read(arrayBuffer, { type: "array" });
  const parts: string[] = [];

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;
    const csv = XLSX.utils
      .sheet_to_csv(sheet, { blankrows: false })
      .trim();
    if (!csv) continue;
    parts.push(`=== شیت: ${sheetName} ===\n${csv}`);
  }

  return {
    type: "xlsx",
    extractedText: parts.join("\n\n").trim(),
    sheetCount: workbook.SheetNames.length,
  };
}

async function renderPdfPageToImage(
  page: pdfjsLib.PDFPageProxy,
  pageNumber: number,
  fileName: string
): Promise<ExtractedPageImage | null> {
  const baseViewport = page.getViewport({ scale: 1 });
  const maxSide = Math.max(baseViewport.width, baseViewport.height, 1);
  const scale = Math.min(1.8, Math.max(1.0, PDF_RENDER_MAX_DIMENSION / maxSide));
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));

  await page.render({
    canvas,
    viewport,
    background: "#ffffff",
  }).promise;

  const dataUrl = canvas.toDataURL("image/jpeg", 0.86);
  const base64 = stripDataUrlPrefix(dataUrl);

  // Release backing buffer promptly
  canvas.width = 0;
  canvas.height = 0;

  if (!base64) return null;
  return {
    name: `${fileName} - صفحه ${pageNumber}`,
    base64,
    dataUrl,
  };
}

async function parsePdfFile(file: File): Promise<ParsedFileResult> {
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(arrayBuffer),
  });
  const pdf = await loadingTask.promise;

  try {
    const pageTexts: string[] = [];
    const scannedImages: ExtractedPageImage[] = [];
    let skippedScannedCount = 0;

    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum += 1) {
      const page = await pdf.getPage(pageNum);
      try {
        const textContent = await page.getTextContent();
        const items = textContent.items as Array<{
          str?: string;
          hasEOL?: boolean;
        }>;

        let pageStr = "";
        for (const item of items) {
          if (typeof item.str !== "string") continue;
          pageStr += item.str;
          pageStr += item.hasEOL ? "\n" : " ";
        }

        const cleaned = pageStr
          .replace(/[ \t]+\n/g, "\n")
          .replace(/\n{3,}/g, "\n\n")
          .trim();

        if (cleaned.length >= SCANNED_PAGE_TEXT_THRESHOLD) {
          pageTexts.push(`--- صفحه ${pageNum} ---\n${cleaned}`);
        } else {
          if (cleaned.length > 0) {
            pageTexts.push(`--- صفحه ${pageNum} (تصویر/اسکن) ---\n${cleaned}`);
          }
          if (scannedImages.length < MAX_SCANNED_PDF_PAGES) {
            const img = await renderPdfPageToImage(page, pageNum, file.name);
            if (img) {
              scannedImages.push(img);
            }
          } else {
            skippedScannedCount += 1;
          }
        }
      } finally {
        page.cleanup();
      }
    }

    if (skippedScannedCount > 0) {
      pageTexts.push(
        `[توجه: ${skippedScannedCount} صفحه اسکن‌شده دیگر به‌دلیل محدودیت ${MAX_SCANNED_PDF_PAGES} تصویر در هر فایل ارسال نشدند.]`
      );
    }

    return {
      type: "pdf",
      extractedText: pageTexts.join("\n\n").trim(),
      extractedImages: scannedImages.length > 0 ? scannedImages : undefined,
      pageCount: pdf.numPages,
      scannedPageCount: scannedImages.length + skippedScannedCount,
    };
  } finally {
    await loadingTask.destroy();
  }
}

const VISION_IMAGE_MAX_DIMENSION = 1024;
const VISION_IMAGE_JPEG_QUALITY = 0.88;

/**
 * Normalizes uploaded images (especially huge RGBA PNGs or WebP screenshots)
 * to a clean RGB JPEG <= 1024px on a white background so Ollama/llama.cpp
 * Vision encoders avoid token-repeat loops and upload faster over tunnels.
 */
async function normalizeImageForVision(
  file: File
): Promise<{ dataUrl?: string; mimeType: string }> {
  const rawDataUrl = await readFileAsDataUrl(file);
  if (!rawDataUrl) {
    return { dataUrl: undefined, mimeType: file.type || "image/png" };
  }

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Image decode failed"));
      el.src = rawDataUrl;
    });

    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (!width || !height) {
      return { dataUrl: rawDataUrl, mimeType: file.type || "image/png" };
    }

    const scale = Math.min(
      1,
      VISION_IMAGE_MAX_DIMENSION / Math.max(width, height)
    );
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    // Re-encode if oversized, non-JPEG (PNG alpha / WebP / GIF), or very large
    const needsReencode =
      scale < 1 ||
      (file.type !== "image/jpeg" && file.type !== "image/jpg") ||
      file.size > 800 * 1024;

    if (!needsReencode) {
      return { dataUrl: rawDataUrl, mimeType: "image/jpeg" };
    }

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return { dataUrl: rawDataUrl, mimeType: file.type || "image/png" };
    }

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const jpegDataUrl = canvas.toDataURL("image/jpeg", VISION_IMAGE_JPEG_QUALITY);
    canvas.width = 0;
    canvas.height = 0;

    return {
      dataUrl: jpegDataUrl || rawDataUrl,
      mimeType: jpegDataUrl ? "image/jpeg" : file.type || "image/png",
    };
  } catch {
    return { dataUrl: rawDataUrl, mimeType: file.type || "image/png" };
  }
}

export async function parseAttachmentFile(file: File): Promise<ParsedFileResult> {
  const type = classifyFile(file);

  try {
    if (type === "image") {
      const normalized = await normalizeImageForVision(file);
      const base64Data = normalized.dataUrl
        ? stripDataUrlPrefix(normalized.dataUrl)
        : undefined;
      return {
        type: "image",
        mimeType: normalized.mimeType,
        previewUrl: normalized.dataUrl,
        data: base64Data,
      };
    }

    if (type === "audio") {
      const durationSec = await getAudioDuration(file);
      return {
        type: "audio",
        durationSec,
      };
    }

    if (type === "pdf") {
      return await parsePdfFile(file);
    }

    if (type === "docx") {
      return await parseDocxFile(file);
    }

    if (type === "xlsx") {
      return await parseExcelFile(file);
    }

    const text = await readFileAsTextUtf8(file);
    return {
      type: "text",
      extractedText: text.trim(),
    };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "خطای نامشخص در پردازش فایل.";
    return {
      type,
      parseError: message,
    };
  }
}

export interface PreparedImagePayload {
  base64: string;
  dataUrl: string;
  mimeType: string;
}

function inferMimeFromDataUrl(dataUrl: string, fallback = "image/png"): string {
  const match = dataUrl.match(/^data:([^;]+);base64,/i);
  return match?.[1]?.toLowerCase() || fallback;
}

/**
 * Combines the user's message with extracted document text and collects all
 * pure Base64 / dataUrl images (direct image uploads + scanned PDF pages).
 */
export function buildAttachmentPayload(
  userText: string,
  attachments?: ChatAttachment[]
): {
  content: string;
  images: PreparedImagePayload[];
} {
  const list = attachments ?? [];
  const docBlocks: string[] = [];
  const images: PreparedImagePayload[] = [];

  for (const att of list) {
    if (att.type === "image" && (att.data || att.previewUrl)) {
      const mime = att.mimeType || "image/png";
      const dataUrl =
        att.previewUrl || (att.data ? `data:${mime};base64,${att.data}` : "");
      const base64 = att.data
        ? stripDataUrlPrefix(att.data)
        : stripDataUrlPrefix(dataUrl);
      const resolvedMime = inferMimeFromDataUrl(dataUrl, mime);
      if (base64 || dataUrl) {
        images.push({ base64, dataUrl, mimeType: resolvedMime });
      }
      continue;
    }

    if (att.extractedText && att.extractedText.trim()) {
      docBlocks.push(
        `--- فایل پیوست‌شده: ${att.name} ---\n${att.extractedText.trim()}`
      );
    }

    if (att.extractedImages && att.extractedImages.length > 0) {
      for (const img of att.extractedImages) {
        const base64 = stripDataUrlPrefix(img.base64 || img.dataUrl);
        const resolvedMime = inferMimeFromDataUrl(img.dataUrl, "image/jpeg");
        if (base64 || img.dataUrl) {
          images.push({ base64, dataUrl: img.dataUrl, mimeType: resolvedMime });
        }
      }
    }
  }

  const trimmed = userText.trim();
  const basePrompt =
    trimmed ||
    (docBlocks.length > 0
      ? "محتوای فایل پیوست‌شده را بررسی و خلاصه کن."
      : images.length > 0
        ? "این عکس را بررسی و توضیح بده."
        : "");

  const content =
    docBlocks.length > 0
      ? `${basePrompt}\n\n${docBlocks.join("\n\n")}`
      : basePrompt;

  return { content, images };
}
