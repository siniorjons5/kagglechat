export type AppView =
  | "chat"
  | "transcribe"
  | "image-prompt"
  | "memory"
  | "servers"
  | "snippets";

export type ServerCategory = "text" | "image";

export type ServerProviderType =
  | "gemini"
  | "ollama"
  | "comfyui"
  | "openai-compatible";

export type ServerConnectionStatus = "idle" | "testing" | "online" | "error";

export interface ServerProfile {
  id: string;
  name: string;
  endpoint: string;
  model: string;
  activeModel?: string;
  category: ServerCategory;
  providerType: ServerProviderType;
  status: ServerConnectionStatus;
  lastLatencyMs?: number;
  lastCheckedAt?: number;
  lastMessage?: string;
  detectedModels?: string[];
  isBuiltIn?: boolean;
}

export interface ActiveServerMap {
  text: string | null;
  image: string | null;
}

export interface CodeSnippet {
  id: string;
  modelName: string;
  tag: string;
  code: string;
  updatedAt: number;
}
