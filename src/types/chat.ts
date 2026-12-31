export type MessageRole = "user" | "assistant";

export type ProviderId = "gemini" | "ollama";

export type TonePresetId =
  | "professional"
  | "friendly"
  | "concise"
  | "technical"
  | "educational";

export type ResponseLengthId =
  | "very-short"
  | "short"
  | "medium"
  | "long"
  | "very-long";

export type ExternalStreamMode = "non-stream" | "stream";

export type ContextWindowLimit = 5 | 10 | 20 | 50 | "all";

export interface SourceCitation {
  url: string;
  title?: string;
}

export type SearchTimeLimit = "d" | "w" | "m" | "";

export interface WebSearchMeta {
  status: "ok" | "error";
  phase?: "planning" | "searching" | "reading";
  query?: string;
  timelimit?: SearchTimeLimit;
  count?: number;
  readCount?: number;
  plannerUsed?: boolean;
  filteredSpamCount?: number;
  error?: string;
}

export interface StreamMetrics {
  evalCount?: number;
  evalDurationNs?: number;
  totalDurationNs?: number;
}

export interface GlobalMemoryItem {
  id: string;
  content: string;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface PerChatSettings {
  maxOutputTokens: number;
  responseLength: ResponseLengthId;
  useWebSearch: boolean;
  enableThinking: boolean;
  tonePreset: TonePresetId;
  customToneInstruction: string;
  perChatMemory: string;
  contextWindowLimit: ContextWindowLimit;
  maxContextTokens: number;
  modelContextTokens: number;
  maxInputTokens: number;
  externalStreamMode: ExternalStreamMode;
  disableGlobalMemory: boolean;
  temperature: number;
}

export interface ExtractedPageImage {
  name: string;
  base64: string;
  dataUrl: string;
}

/**
 * Attachment schema supporting images, parsed documents (PDF/DOCX/XLSX/text),
 * and audio files for Whisper transcription.
 */
export interface ChatAttachment {
  id: string;
  name: string;
  mimeType: string;
  type: "image" | "pdf" | "docx" | "xlsx" | "text" | "audio";
  size?: number;
  data?: string;
  previewUrl?: string;
  extractedText?: string;
  extractedImages?: ExtractedPageImage[];
  pageCount?: number;
  scannedPageCount?: number;
  sheetCount?: number;
  durationSec?: number;
  audioFile?: File;
  parseError?: string;
}

/**
 * Modular settings shape prepared for future provider switching (e.g. Ollama
 * via Cloudflare Tunnel), web search toggle, and custom system prompts.
 */
export interface ChatSettings {
  provider: ProviderId;
  model: string;
  systemPrompt?: string;
  enableWebSearch: boolean;
  localEndpoint?: string;
}

export interface ChatMessage {
  id: string;
  role: MessageRole;
  content: string;
  thinking?: string;
  createdAt: number;
  durationMs?: number;
  firstTokenMs?: number;
  tokenCount?: number;
  tokensPerSec?: number;
  metricsSource?: "server" | "estimated";
  sources?: SourceCitation[];
  webSearchMeta?: WebSearchMeta;
  attachments?: ChatAttachment[];
  error?: boolean;
  isStreaming?: boolean;
}

export type StreamEvent =
  | { type: "delta"; text: string }
  | { type: "thinking"; text: string }
  | { type: "metrics"; metrics: StreamMetrics }
  | { type: "sources"; sources: SourceCitation[] }
  | { type: "web-search-status"; meta: WebSearchMeta }
  | { type: "done" }
  | { type: "error"; message: string };
