import { useState } from "react";
import { ChatInput } from "./components/ChatInput.tsx";
import { ChatSettingsDrawer } from "./components/ChatSettingsDrawer.tsx";
import { EmptyState } from "./components/EmptyState.tsx";
import { GlobalMemoryView } from "./components/GlobalMemoryView.tsx";
import { ImagePromptView } from "./components/ImagePromptView.tsx";
import { MessageList } from "./components/MessageList.tsx";
import { ServersView } from "./components/ServersView.tsx";
import { Sidebar } from "./components/Sidebar.tsx";
import { SnippetsView } from "./components/SnippetsView.tsx";
import { TopBar } from "./components/TopBar.tsx";
import { TranscribeView } from "./components/TranscribeView.tsx";
import { DEFAULT_PER_CHAT_SETTINGS } from "./config/defaults.ts";
import { useChat } from "./hooks/useChat.ts";
import { useGlobalMemory } from "./hooks/useGlobalMemory.ts";
import { usePerChatSettings } from "./hooks/usePerChatSettings.ts";
import { useServers } from "./hooks/useServers.ts";
import { useSnippets } from "./hooks/useSnippets.ts";
import type { ChatAttachment } from "./types/chat.ts";
import type { AppView } from "./types/workspace.ts";
import {
  loadStoredSearchUrl,
  saveStoredSearchUrl,
} from "./utils/searchClient.ts";
import {
  loadStoredWhisperUrl,
  resolveWhisperBaseUrl,
  saveStoredWhisperUrl,
} from "./utils/whisperClient.ts";

export default function App() {
  const [activeView, setActiveView] = useState<AppView>("chat");
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [whisperUrl, setWhisperUrl] = useState<string>(() =>
    loadStoredWhisperUrl()
  );
  const [searchUrl, setSearchUrl] = useState<string>(() =>
    loadStoredSearchUrl()
  );
  const [pendingTranscribeFile, setPendingTranscribeFile] = useState<File | null>(
    null
  );
  const [pendingChatDraft, setPendingChatDraft] = useState<{
    id: number;
    text: string;
  } | null>(null);

  const chat = useChat();
  const globalMemoryStore = useGlobalMemory();
  const perChatStore = usePerChatSettings(chat.sessionId);
  const serverStore = useServers();
  const snippetStore = useSnippets();

  const fallbackServerEndpoint =
    serverStore.activeTextServer &&
    serverStore.activeTextServer.providerType !== "gemini"
      ? serverStore.activeTextServer.endpoint
      : undefined;
  const resolvedWhisperBaseUrl = resolveWhisperBaseUrl(
    whisperUrl,
    fallbackServerEndpoint
  );

  const handleChangeWhisperUrl = (nextUrl: string) => {
    setWhisperUrl(nextUrl);
    saveStoredWhisperUrl(nextUrl);
  };

  const handleChangeSearchUrl = (nextUrl: string) => {
    setSearchUrl(nextUrl);
    saveStoredSearchUrl(nextUrl);
  };

  const handleOpenTranscribe = (file?: File) => {
    if (file) {
      setPendingTranscribeFile(file);
    }
    setActiveView("transcribe");
  };

  const handleSendTranscriptToNewChat = (
    transcript: string,
    sourceFileName?: string
  ) => {
    const cleaned = transcript.trim();
    if (!cleaned) return;
    chat.startNewChat();
    const header = sourceFileName
      ? `لطفاً متن استخراج‌شده از فایل صوتی «${sourceFileName}» را بررسی و خلاصه کن:`
      : "لطفاً متن استخراج‌شده از فایل صوتی زیر را بررسی و خلاصه کن:";
    setPendingChatDraft({
      id: Date.now(),
      text: `${header}\n\n${cleaned}`,
    });
    setActiveView("chat");
  };

  const hasMessages = chat.messages.length > 0;
  const activeGlobalMemoryCount = globalMemoryStore.items.filter(
    (item) => item.enabled && item.content.trim().length > 0
  ).length;

  const hasActiveCustomizations =
    perChatStore.currentSettings.useWebSearch ||
    perChatStore.currentSettings.enableThinking ||
    perChatStore.currentSettings.responseLength !==
      DEFAULT_PER_CHAT_SETTINGS.responseLength ||
    perChatStore.currentSettings.perChatMemory.trim().length > 0 ||
    perChatStore.currentSettings.customToneInstruction.trim().length > 0 ||
    perChatStore.currentSettings.tonePreset !==
      DEFAULT_PER_CHAT_SETTINGS.tonePreset ||
    perChatStore.currentSettings.maxOutputTokens !==
      DEFAULT_PER_CHAT_SETTINGS.maxOutputTokens ||
    perChatStore.currentSettings.contextWindowLimit !==
      DEFAULT_PER_CHAT_SETTINGS.contextWindowLimit ||
    perChatStore.currentSettings.modelContextTokens !==
      DEFAULT_PER_CHAT_SETTINGS.modelContextTokens ||
    perChatStore.currentSettings.maxInputTokens !==
      DEFAULT_PER_CHAT_SETTINGS.maxInputTokens ||
    perChatStore.currentSettings.externalStreamMode !==
      DEFAULT_PER_CHAT_SETTINGS.externalStreamMode ||
    perChatStore.currentSettings.disableGlobalMemory ||
    activeGlobalMemoryCount > 0;

  const handleSend = (text: string, attachments?: ChatAttachment[]) => {
    const activeServerId = serverStore.activeTextServer?.id;
    void chat.sendMessage(text, {
      attachments,
      globalMemory: globalMemoryStore.items,
      perChatSettings: perChatStore.currentSettings,
      activeServer: serverStore.activeTextServer,
      searchUrl,
      onModelDetected: activeServerId
        ? (info) => serverStore.updateDetectedServerMeta(activeServerId, info)
        : undefined,
    });
  };

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-[#0c0e11] text-[#eceef2]">
      <Sidebar
        activeView={activeView}
        onSelectView={setActiveView}
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
        activeTextServer={serverStore.activeTextServer}
        activeImageServer={serverStore.activeImageServer}
      />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <TopBar
          activeView={activeView}
          elapsedMs={chat.timer.elapsedMs}
          startedAtMs={chat.timer.startedAtMs}
          formattedTime={chat.timer.formattedTime}
          isTimerRunning={chat.timer.isRunning}
          hasRecordedTime={chat.timer.hasRecorded}
          hasMessages={hasMessages}
          hasActiveCustomizations={hasActiveCustomizations}
          activeTextServer={serverStore.activeTextServer}
          activeImageServer={serverStore.activeImageServer}
          onNewChat={chat.startNewChat}
          onOpenMenu={() => setIsSidebarOpen(true)}
          onOpenServers={() => setActiveView("servers")}
          onOpenSettings={() => setIsSettingsOpen(true)}
        />

        <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {activeView === "chat" ? (
            <>
              {hasMessages ? (
                <MessageList
                  messages={chat.messages}
                  isStreaming={chat.isStreaming}
                />
              ) : (
                <EmptyState onSelectPrompt={(prompt) => handleSend(prompt)} />
              )}

              <ChatInput
                isStreaming={chat.isStreaming}
                enableWebSearch={perChatStore.currentSettings.useWebSearch}
                onToggleWebSearch={perChatStore.toggleWebSearch}
                enableThinking={Boolean(perChatStore.currentSettings.enableThinking)}
                onToggleThinking={() =>
                  perChatStore.updateCurrentSettings({
                    enableThinking: !perChatStore.currentSettings.enableThinking,
                  })
                }
                responseLength={perChatStore.currentSettings.responseLength}
                onChangeResponseLength={(length) =>
                  perChatStore.updateCurrentSettings({ responseLength: length })
                }
                maxInputTokens={perChatStore.currentSettings.maxInputTokens}
                whisperBaseUrl={resolvedWhisperBaseUrl}
                isExternalServer={Boolean(fallbackServerEndpoint)}
                hasSearchUrl={Boolean(searchUrl.trim())}
                pendingDraft={pendingChatDraft}
                onConsumeDraft={() => setPendingChatDraft(null)}
                onOpenTranscribe={handleOpenTranscribe}
                onSend={handleSend}
                onStop={chat.stopGenerating}
              />
            </>
          ) : null}

          {activeView === "transcribe" ? (
            <TranscribeView
              whisperUrl={whisperUrl}
              onChangeWhisperUrl={handleChangeWhisperUrl}
              fallbackServerEndpoint={fallbackServerEndpoint}
              initialFile={pendingTranscribeFile}
              onConsumeInitialFile={() => setPendingTranscribeFile(null)}
              onSendToNewChat={handleSendTranscriptToNewChat}
            />
          ) : null}

          {activeView === "memory" ? (
            <GlobalMemoryView
              items={globalMemoryStore.items}
              onAdd={globalMemoryStore.addItem}
              onUpdate={globalMemoryStore.updateItem}
              onToggle={globalMemoryStore.toggleItem}
              onDelete={globalMemoryStore.deleteItem}
            />
          ) : null}

          {activeView === "image-prompt" ? <ImagePromptView /> : null}

          {activeView === "servers" ? (
            <ServersView
              servers={serverStore.servers}
              activeIds={serverStore.activeIds}
              searchUrl={searchUrl}
              onChangeSearchUrl={handleChangeSearchUrl}
              onAdd={serverStore.addServer}
              onUpdate={serverStore.updateServer}
              onDelete={serverStore.deleteServer}
              onSetActive={serverStore.setActiveServer}
              onTest={serverStore.testConnection}
              onImportJson={serverStore.importServersJson}
            />
          ) : null}

          {activeView === "snippets" ? (
            <SnippetsView
              snippets={snippetStore.snippets}
              onAdd={snippetStore.addSnippet}
              onUpdate={snippetStore.updateSnippet}
              onDelete={snippetStore.deleteSnippet}
            />
          ) : null}
        </main>
      </div>

      <ChatSettingsDrawer
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        settings={perChatStore.currentSettings}
        onUpdate={perChatStore.updateCurrentSettings}
        onReset={perChatStore.resetCurrentSettings}
        messages={chat.messages}
        globalMemory={globalMemoryStore.items}
        onOpenGlobalMemory={() => setActiveView("memory")}
      />
    </div>
  );
}
