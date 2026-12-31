import { geminiProvider } from "./geminiProvider.ts";
import type { ChatProvider } from "./types.ts";

const providers: Record<string, ChatProvider> = {
  gemini: geminiProvider,
  // Future providers (e.g. "ollama" over Cloudflare Tunnel) register here.
};

export function getProvider(providerId?: string): ChatProvider {
  if (!providerId || providerId === "gemini") {
    return providers.gemini;
  }
  const found = providers[providerId];
  if (!found) {
    throw new Error(`سرویس‌دهنده «${providerId}» هنوز فعال نشده است.`);
  }
  return found;
}

export function resetAllProviderSessions(sessionId: string): void {
  for (const provider of Object.values(providers)) {
    provider.resetSession(sessionId);
  }
}
