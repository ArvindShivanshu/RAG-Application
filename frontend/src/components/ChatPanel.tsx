import { useEffect, useRef, useState } from "react";
import { ArrowUp, Bot, Check, Copy, FileText, Loader2, Sparkles, Square, Trash2, User, X } from "lucide-react";

import type { UiChatEntry } from "../types/rag";
import { FormattedAnswer } from "./FormattedAnswer";

const SAMPLE_PROMPTS = [
  {
    title: "Summarize key points",
    prompt: "Summarize the main points from the uploaded documents.",
  },
  {
    title: "Extract sources & data",
    prompt: "What key datasets, URLs, or sources are listed?",
  },
  {
    title: "Core findings & citations",
    prompt: "Explain the core findings and cite the document filenames.",
  },
];

interface ChatPanelProps {
  messages: UiChatEntry[];
  isQuerying: boolean;
  indexedDocCount: number;
  onSendQuestion: (question: string) => Promise<void>;
  onStopStreaming: () => void;
  onClearChat: () => void;
}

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

  return (
    <main className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[#090d16]">
      <header className="flex shrink-0 items-center justify-between border-b border-white/10 bg-[#0b101b] px-6 py-4">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-white">Document Q&amp;A</h2>
          <p className="text-xs text-slate-400">
            {indexedDocCount} indexed document{indexedDocCount === 1 ? "" : "s"}
          </p>
        </div>

        {messages.length > 0 && (
          <button
            type="button"
            onClick={onClearChat}
            disabled={isQuerying}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:bg-white/10 hover:text-white disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear chat
          </button>
        )}
      </header>

      <div
        ref={scrollContainerRef}
        className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-8"
      >
        <div className="mx-auto flex h-full max-w-3xl flex-col space-y-6">
          {messages.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center py-6 text-center">
              <div className="mb-3.5 rounded-2xl border border-sky-400/20 bg-sky-500/10 p-3 text-sky-400">
                <Sparkles className="h-5 w-5" />
              </div>

              <h3 className="text-2xl font-semibold tracking-tight text-white">
                Ask your knowledge base
              </h3>
              <p className="mt-2 max-w-md text-sm text-slate-400">
                {indexedDocCount > 0
                  ? "Ask a question below or pick a prompt to query your indexed files."
                  : "Upload PDF, TXT, or Markdown files on the left, then ask anything below."}
              </p>

              <div className="mt-6 grid w-full max-w-2xl gap-2.5 sm:grid-cols-3">
                {SAMPLE_PROMPTS.map((item) => (
                  <button
                    key={item.title}
                    type="button"
                    onClick={() => void onSendQuestion(item.prompt)}
                    disabled={isQuerying}
                    className="group flex flex-col items-start gap-1.5 rounded-xl border border-white/10 bg-slate-900/65 p-3.5 text-left transition hover:border-sky-400/40 hover:bg-slate-900/95 disabled:opacity-50"
                  >
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-300 group-hover:text-sky-200">
                      <FileText className="h-3.5 w-3.5" />
                      {item.title}
                    </span>
                    <span className="text-xs leading-relaxed text-slate-400 group-hover:text-slate-300">
                      {item.prompt}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((entry) => (
              <div
                key={entry.id}
                className={`flex gap-3 ${entry.role === "user" ? "justify-end" : "justify-start"}`}
              >
                {entry.role === "assistant" && (
                  <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-indigo-400/25 bg-indigo-500/15 text-indigo-300">
                    <Bot className="h-4 w-4" />
                  </div>
                )}

                {entry.role === "user" ? (
                  <div className="max-w-[82%] rounded-2xl border border-indigo-400/20 bg-indigo-600/85 px-4 py-3 text-sm leading-relaxed text-white">
                    <p className="whitespace-pre-wrap">{entry.content}</p>
                  </div>
                ) : entry.isError ? (
                  <div className="max-w-[85%] rounded-2xl border border-rose-400/25 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
                    <p>{entry.content}</p>
                  </div>
                ) : (
                  <div className="w-full max-w-[88%] rounded-2xl border border-white/10 bg-slate-900/75 px-4 py-3.5">
                    {entry.isStreaming && entry.content.length === 0 ? (
                      <div className="flex items-center gap-2.5 py-0.5 text-sm text-slate-400">
                        <Loader2 className="h-4 w-4 animate-spin text-sky-400" />
                        <span>
                          {entry.stage === "generating"
                            ? "Generating answer…"
                            : "Searching documents…"}
                        </span>
                      </div>
                    ) : (
                      <>
                        <FormattedAnswer content={entry.content} isStreaming={entry.isStreaming} />

                        {!entry.isStreaming && (
                          <div className="mt-2 flex justify-end">
                            <button
                              type="button"
                              onClick={() => void handleCopy(entry.id, entry.content)}
                              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-slate-400 transition hover:bg-white/5 hover:text-slate-200"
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

                {entry.role === "user" && (
                  <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/10 text-slate-200">
                    <User className="h-4 w-4" />
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      <div className="shrink-0 border-t border-white/10 bg-[#0b101b] px-4 py-4 sm:px-8">
        <div className="mx-auto max-w-3xl">
          <form
            onSubmit={handleSubmit}
            className="flex w-full items-center gap-2 rounded-2xl border border-white/10 bg-slate-900/90 p-2 pl-4 transition-colors focus-within:border-sky-400/45"
          >
            <textarea
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Ask a question about your uploaded documents… (Enter to send)"
              className="max-h-40 min-h-[40px] flex-1 resize-none bg-transparent py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
            />

            {input.length > 0 && !isQuerying && (
              <button
                type="button"
                onClick={() => setInput("")}
                title="Clear input"
                aria-label="Clear input"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-400 transition hover:bg-white/10 hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            )}

            {isQuerying ? (
              <button
                type="button"
                onClick={onStopStreaming}
                className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-2 rounded-xl border border-rose-400/35 bg-rose-500/15 px-4 text-xs font-semibold text-rose-200 transition hover:border-rose-400/55 hover:bg-rose-500/25"
              >
                <Square className="h-3 w-3 animate-pulse fill-current" />
                <span>Stop</span>
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                className={`inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-4 text-sm font-medium transition ${
                  input.trim()
                    ? "cursor-pointer bg-sky-500 text-slate-950 hover:bg-sky-400"
                    : "cursor-not-allowed border border-white/10 bg-white/5 text-slate-500"
                }`}
              >
                <span>Send</span>
                <ArrowUp className="h-4 w-4 stroke-[2.2]" />
              </button>
            )}
          </form>
        </div>
      </div>
    </main>
  );
}
