import { ChatInput } from "./components/ChatInput.tsx";
import { EmptyState } from "./components/EmptyState.tsx";
import { MessageList } from "./components/MessageList.tsx";
import { TopBar } from "./components/TopBar.tsx";
import { useChat } from "./hooks/useChat.ts";

export default function App() {
  const {
    messages,
    isStreaming,
    timer,
    sendMessage,
    stopGenerating,
    startNewChat,
  } = useChat();

  const hasMessages = messages.length > 0;

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-[#0c0e11] text-[#eceef2]">
      <TopBar
        formattedTime={timer.formattedTime}
        isTimerRunning={timer.isRunning}
        hasRecordedTime={timer.hasRecorded}
        hasMessages={hasMessages}
        onNewChat={startNewChat}
      />

      <main className="flex min-h-0 flex-1 flex-col">
        {hasMessages ? (
          <MessageList messages={messages} isStreaming={isStreaming} />
        ) : (
          <EmptyState onSelectPrompt={(prompt) => void sendMessage(prompt)} />
        )}

        <ChatInput
          isStreaming={isStreaming}
          onSend={(text) => void sendMessage(text)}
          onStop={stopGenerating}
        />
      </main>
    </div>
  );
}
