export interface IncomingMessage {
  role: "user" | "assistant";
  content: string;
}

export interface IncomingAttachment {
  id: string;
  name: string;
  mimeType: string;
  type: "image" | "pdf" | "text";
  data?: string;
}

export interface StreamChatRequest {
  sessionId: string;
  messages: IncomingMessage[];
  model?: string;
  systemPrompt?: string;
  enableWebSearch?: boolean;
  localEndpoint?: string;
  attachments?: IncomingAttachment[];
  signal: AbortSignal;
  onDelta: (text: string) => void;
}

export interface ChatProvider {
  readonly id: string;
  streamChat(request: StreamChatRequest): Promise<void>;
  resetSession(sessionId: string): void;
}
