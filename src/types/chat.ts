export type MessageRole = "user" | "assistant";

export type ProviderId = "gemini" | "ollama";

/**
 * Reserved attachment schema for upcoming PDF, text, and image upload support.
 */
export interface ChatAttachment {
  id: string;
  name: string;
  mimeType: string;
  type: "image" | "pdf" | "text";
  size?: number;
  data?: string;
  previewUrl?: string;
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
  createdAt: number;
  durationMs?: number;
  firstTokenMs?: number;
  tokenCount?: number;
  tokensPerSec?: number;
  attachments?: ChatAttachment[];
  error?: boolean;
  isStreaming?: boolean;
}

export type StreamEvent =
  | { type: "delta"; text: string }
  | { type: "done" }
  | { type: "error"; message: string };
