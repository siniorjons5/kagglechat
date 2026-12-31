import { useState } from "react";
import { ChatInput } from "./components/ChatInput.tsx";
import { EmptyState } from "./components/EmptyState.tsx";
import { ImagePromptView } from "./components/ImagePromptView.tsx";
import { MessageList } from "./components/MessageList.tsx";
import { ServersView } from "./components/ServersView.tsx";
import { Sidebar } from "./components/Sidebar.tsx";
import { SnippetsView } from "./components/SnippetsView.tsx";
import { TopBar } from "./components/TopBar.tsx";
import { useChat } from "./hooks/useChat.ts";
import { useServers } from "./hooks/useServers.ts";
import { useSnippets } from "./hooks/useSnippets.ts";
import type { AppView } from "./types/workspace.ts";

export default function App() {
  const [activeView, setActiveView] = useState<AppView>("chat");
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  const chat = useChat();
  const serverStore = useServers();
  const snippetStore = useSnippets();

  const hasMessages = chat.messages.length > 0;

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
          formattedTime={chat.timer.formattedTime}
          isTimerRunning={chat.timer.isRunning}
          hasRecordedTime={chat.timer.hasRecorded}
          hasMessages={hasMessages}
          activeTextServer={serverStore.activeTextServer}
          activeImageServer={serverStore.activeImageServer}
          onNewChat={chat.startNewChat}
          onOpenMenu={() => setIsSidebarOpen(true)}
          onOpenServers={() => setActiveView("servers")}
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
                <EmptyState
                  onSelectPrompt={(prompt) => void chat.sendMessage(prompt)}
                />
              )}

              <ChatInput
                isStreaming={chat.isStreaming}
                enableWebSearch={chat.settings.enableWebSearch}
                onToggleWebSearch={chat.toggleWebSearch}
                onSend={(text, attachments) =>
                  void chat.sendMessage(text, attachments)
                }
                onStop={chat.stopGenerating}
              />
            </>
          ) : null}

          {activeView === "image-prompt" ? <ImagePromptView /> : null}

          {activeView === "servers" ? (
            <ServersView
              servers={serverStore.servers}
              activeIds={serverStore.activeIds}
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
    </div>
  );
}
