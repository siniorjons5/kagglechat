export interface IncomingMessage {
  role: "user" | "assistant";
  content: string;
}

export interface IncomingImage {
  data: string;
  mimeType: string;
}

export interface IncomingAttachment {
  id: string;
  name: string;
  mimeType: string;
  type: "image" | "pdf" | "docx" | "xlsx" | "text" | "audio";
  data?: string;
}

export interface SourceCitation {
  url: string;
  title?: string;
}

export interface OllamaCompatibleOptions {
  num_predict?: number;
  temperature?: number;
}

export interface StreamChatRequest {
  sessionId: string;
  messages: IncomingMessage[];
  model?: string;
  systemPrompt?: string;
  maxOutputTokens?: number;
  temperature?: number;
  useWebSearch?: boolean;
  enableWebSearch?: boolean;
  enableThinking?: boolean;
  localEndpoint?: string;
  ollamaOptions?: OllamaCompatibleOptions;
  images?: IncomingImage[];
  attachments?: IncomingAttachment[];
  signal: AbortSignal;
  onDelta: (text: string) => void;
  onSources?: (sources: SourceCitation[]) => void;
}

export interface ChatProvider {
  readonly id: string;
  streamChat(request: StreamChatRequest): Promise<void>;
  resetSession(sessionId: string): void;
}
