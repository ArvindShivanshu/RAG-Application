import { useEffect, useRef, useState } from "react";
import { Bot, Loader2, Send, Sparkles, Trash2, User } from "lucide-react";

import type { UiChatEntry } from "../types/rag";
import { FormattedAnswer } from "./FormattedAnswer";
import { SourceCitations } from "./SourceCitations";

interface ChatPanelProps {
  messages: UiChatEntry[];
  isQuerying: boolean;
  indexedDocCount: number;
  onSendQuestion: (question: string) => Promise<void>;
  onClearChat: () => void;
}

const SAMPLE_PROMPTS = [
  "Summarize the main points from the uploaded documents.",
  "What key terms or technologies are mentioned?",
  "List the steps or requirements described in the files.",
];

export function ChatPanel({
  messages,
  isQuerying,
  indexedDocCount,
  onSendQuestion,
  onClearChat,
}: ChatPanelProps) {
  const [input, setInput] = useState("");
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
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

  return (
    <main className="flex min-h-0 flex-1 flex-col bg-white">
      <header className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Document Q&amp;A</h2>
          <p className="text-xs text-slate-500">
            Grounded answers from {indexedDocCount} indexed document
            {indexedDocCount === 1 ? "" : "s"}
          </p>
        </div>

        {messages.length > 0 && (
          <button
            type="button"
            onClick={onClearChat}
            disabled={isQuerying}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear chat
          </button>
        )}
      </header>

      <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
        <div className="mx-auto max-w-3xl space-y-6">
          {messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <div className="mb-4 rounded-2xl bg-indigo-50 p-3.5 text-indigo-600">
                <Sparkles className="h-6 w-6" />
              </div>
              <h3 className="text-lg font-semibold text-slate-900">
                Ask anything about your uploaded documents
              </h3>
              <p className="mt-2 max-w-md text-sm text-slate-500">
                Answers are generated strictly from the top matching chunks retrieved via pgvector
                cosine similarity, with expandable source citations.
              </p>

              <div className="mt-6 grid w-full max-w-xl gap-2 sm:grid-cols-3">
                {SAMPLE_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void onSendQuestion(prompt)}
                    disabled={isQuerying}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-left text-xs leading-relaxed text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50/40"
                  >
                    {prompt}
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
                  <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-indigo-600">
                    <Bot className="h-4 w-4" />
                  </div>
                )}

                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-3 ${
                    entry.role === "user"
                      ? "bg-slate-900 text-sm leading-relaxed text-white"
                      : entry.isError
                        ? "border border-rose-200 bg-rose-50 text-sm text-rose-700"
                        : "w-full border border-slate-200 bg-white shadow-2xs"
                  }`}
                >
                  {entry.role === "user" ? (
                    <p className="whitespace-pre-wrap">{entry.content}</p>
                  ) : entry.isError ? (
                    <p>{entry.content}</p>
                  ) : (
                    <>
                      <FormattedAnswer content={entry.content} />
                      <SourceCitations
                        sources={entry.sources ?? []}
                        chunks={entry.chunks ?? []}
                      />
                    </>
                  )}
                </div>

                {entry.role === "user" && (
                  <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-200 text-slate-700">
                    <User className="h-4 w-4" />
                  </div>
                )}
              </div>
            ))
          )}

          {isQuerying && (
            <div className="flex items-start gap-3">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-indigo-600">
                <Bot className="h-4 w-4" />
              </div>
              <div className="inline-flex items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
                <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
                Searching relevant chunks and generating answer…
              </div>
            </div>
          )}

          <div ref={bottomRef} />
        </div>
      </div>

      <div className="border-t border-slate-200 bg-white px-4 py-4 sm:px-8">
        <form onSubmit={handleSubmit} className="mx-auto flex max-w-3xl items-end gap-2">
          <textarea
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Ask a question about your uploaded documents… (Enter to send)"
            className="max-h-40 min-h-[44px] flex-1 resize-y rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!input.trim() || isQuerying}
            className="inline-flex h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-slate-900 px-4 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {isQuerying ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
            <span>Ask</span>
          </button>
        </form>
      </div>
    </main>
  );
}
