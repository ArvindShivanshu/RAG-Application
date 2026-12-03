import { useEffect, useRef, useState } from "react";
import { ArrowUp, Check, Copy, FileText, Loader2, Search, Square, Trash2, X } from "lucide-react";

import type { UiChatEntry } from "../types/rag";
import { FormattedAnswer } from "./FormattedAnswer";

interface ChatPanelProps {
  messages: UiChatEntry[];
  isQuerying: boolean;
  indexedDocCount: number;
  onSendQuestion: (question: string) => Promise<void>;
  onStopStreaming: () => void;
  onClearChat: () => void;
}

const SUGGESTION_CHIPS = [
  {
    label: "Summarize key points",
    prompt: "Summarize the main points from the uploaded documents.",
  },
  {
    label: "Extract data & sources",
    prompt: "What key datasets, URLs, or sources are listed?",
  },
  {
    label: "Explain core findings",
    prompt: "Explain the core findings and cite the document filenames.",
  },
];

export function ChatPanel({
  messages,
  isQuerying,
  indexedDocCount,
  onSendQuestion,
  onStopStreaming,
  onClearChat,
}: ChatPanelProps) {
  const [input, setInput] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || messages.length === 0) return;
    el.scrollTop = el.scrollHeight;
  }, [messages, isQuerying]);

  const submitQuestion = async () => {
    const trimmed = input.trim();
    if (!trimmed || isQuerying) return;
    setInput("");
    await onSendQuestion(trimmed);
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void submitQuestion();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void submitQuestion();
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1600);
    } catch {
      // Clipboard unavailable in insecure contexts
    }
  };

  const renderComposer = (compactMargin = false) => (
    <form
      onSubmit={handleSubmit}
      className={`w-full rounded-[var(--rb-r-xl)] border border-white/[0.10] bg-[#111113] px-3.5 py-2.5 transition-colors focus-within:border-white/25 ${
        compactMargin ? "" : "mx-auto max-w-2xl"
      }`}
    >
      <div className="flex items-start gap-2">
        <textarea
          rows={1}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Ask anything about your documents…"
          className="max-h-36 min-h-[36px] flex-1 resize-none bg-transparent py-1 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
        />

        {input.length > 0 && !isQuerying && (
          <button
            type="button"
            onClick={() => setInput("")}
            title="Clear input"
            aria-label="Clear input"
            className="mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-[var(--rb-r-xs)] text-zinc-500 transition hover:bg-white/[0.08] hover:text-zinc-200"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <div className="mt-2 flex items-center justify-between pt-1">
        <span className="inline-flex items-center gap-1.5 text-[11px] text-zinc-500">
          <Search className="h-3 w-3" />
          {indexedDocCount} source{indexedDocCount === 1 ? "" : "s"} active
        </span>

        {isQuerying ? (
          <button
            type="button"
            onClick={onStopStreaming}
            title="Stop generating"
            aria-label="Stop generating"
            className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[var(--rb-r-md)] bg-white text-zinc-950 transition hover:bg-zinc-200"
          >
            <Square className="h-3 w-3 fill-current" />
          </button>
        ) : (
          <button
            type="submit"
            disabled={!input.trim()}
            title="Send question"
            aria-label="Send question"
            className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--rb-r-md)] transition ${
              input.trim()
                ? "cursor-pointer bg-white text-zinc-950 hover:bg-zinc-200"
                : "cursor-not-allowed bg-white/[0.07] text-zinc-600"
            }`}
          >
            <ArrowUp className="h-4 w-4 stroke-[2.2]" />
          </button>
        )}
      </div>
    </form>
  );

  return (
    <main className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[#09090b]">
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-white/[0.08] bg-[#09090b] px-6">
        <div className="flex items-center gap-3">
          <h2 className="text-sm font-medium text-zinc-100">Document Q&amp;A</h2>
          <span className="text-xs text-zinc-500">
            {indexedDocCount} indexed document{indexedDocCount === 1 ? "" : "s"}
          </span>
        </div>

        {messages.length > 0 && (
          <button
            type="button"
            onClick={onClearChat}
            disabled={isQuerying}
            className="inline-flex items-center gap-1.5 rounded-[var(--rb-r-sm)] border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-xs font-medium text-zinc-300 transition hover:bg-white/[0.08] hover:text-white disabled:opacity-50"
          >
            <Trash2 className="h-3 w-3" />
            Clear chat
          </button>
        )}
      </header>

      <div
        ref={scrollContainerRef}
        className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-8"
      >
        <div className="mx-auto flex min-h-full max-w-2xl flex-col">
          {messages.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center py-8 text-center">
              <h3 className="text-xl font-medium tracking-tight text-zinc-100">
                Ask your knowledge base
              </h3>
              <p className="mt-1.5 max-w-md text-xs text-zinc-500">
                {indexedDocCount > 0
                  ? "Ask a question directly below, or start with a quick prompt."
                  : "Add a PDF, TXT, or Markdown file in the sidebar to begin."}
              </p>

              <div className="mt-6 w-full">{renderComposer(true)}</div>

              <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                {SUGGESTION_CHIPS.map((chip) => (
                  <button
                    key={chip.label}
                    type="button"
                    onClick={() => void onSendQuestion(chip.prompt)}
                    disabled={isQuerying}
                    className="inline-flex items-center gap-1.5 rounded-[var(--rb-r-md)] border border-white/[0.08] bg-[#111113] px-3 py-1.5 text-xs text-zinc-300 transition hover:border-white/20 hover:bg-zinc-900 hover:text-zinc-100 disabled:opacity-50"
                  >
                    <FileText className="h-3 w-3 text-zinc-500" />
                    <span>{chip.label}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-5 pb-2">
              {messages.map((entry) => (
                <div
                  key={entry.id}
                  className={`flex ${entry.role === "user" ? "justify-end" : "justify-start"}`}
                >
                  {entry.role === "user" ? (
                    <div className="max-w-[78%] rounded-[var(--rb-r-lg)] border border-white/[0.08] bg-[#141417] px-3.5 py-2 text-sm leading-relaxed text-zinc-100">
                      <p className="whitespace-pre-wrap">{entry.content}</p>
                    </div>
                  ) : entry.isError ? (
                    <div className="max-w-[85%] rounded-[var(--rb-r-lg)] border border-rose-500/20 bg-rose-500/10 px-3.5 py-2.5 text-sm text-rose-200">
                      <p>{entry.content}</p>
                    </div>
                  ) : (
                    <div className="group w-full">
                      {entry.isStreaming && entry.content.length === 0 ? (
                        <div className="flex items-center gap-2 py-1 text-xs text-zinc-400">
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-zinc-400" />
                          <span>
                            {entry.stage === "generating"
                              ? "Writing response…"
                              : "Searching sources…"}
                          </span>
                        </div>
                      ) : (
                        <>
                          <FormattedAnswer
                            content={entry.content}
                            isStreaming={entry.isStreaming}
                          />

                          {!entry.isStreaming && (
                            <div className="mt-2 flex items-center justify-end opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                              <button
                                type="button"
                                onClick={() => void handleCopy(entry.id, entry.content)}
                                className="inline-flex items-center gap-1 rounded-[var(--rb-r-xs)] px-2 py-1 text-[11px] text-zinc-500 transition hover:bg-white/[0.06] hover:text-zinc-200"
                              >
                                {copiedId === entry.id ? (
                                  <>
                                    <Check className="h-3 w-3 text-emerald-400" />
                                    <span className="text-emerald-300">Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="h-3 w-3" />
                                    <span>Copy</span>
                                  </>
                                )}
                              </button>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {messages.length > 0 && (
        <div className="shrink-0 border-t border-white/[0.08] bg-[#09090b] px-4 py-3.5 sm:px-8">
          {renderComposer()}
        </div>
      )}
    </main>
  );
}
