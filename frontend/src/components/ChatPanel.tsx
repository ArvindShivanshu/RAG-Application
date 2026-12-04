import { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  Check,
  Copy,
  CornerDownRight,
  FileText,
  Loader2,
  Moon,
  Search,
  Square,
  SquarePen,
  Sun,
  X,
} from "lucide-react";

import type { UiChatEntry } from "../types/rag";
import { FILE_EXT_PATTERN, FormattedAnswer } from "./FormattedAnswer";

const FOLLOWUP_CITATION_RE = new RegExp(`\\s*\\[[^\\]\\n]+\\.${FILE_EXT_PATTERN}\\]`, "gi");

interface ChatPanelProps {
  messages: UiChatEntry[];
  isQuerying: boolean;
  indexedDocCount: number;
  theme: "light" | "dark";
  onToggleTheme: () => void;
  onSendQuestion: (question: string) => Promise<void>;
  onStopStreaming: () => void;
  onNewChat: () => void;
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

function extractFollowUpQuestion(content: string): {
  body: string;
  followUp: string | null;
} {
  const trimmed = content.trim();
  if (!trimmed) return { body: content, followUp: null };
  if (trimmed.toLowerCase().includes("i don't have enough information in the uploaded documents")) {
    return {
      body: "I don't have enough information in the uploaded documents.",
      followUp: null,
    };
  }
  const lines = trimmed.split("\n");
  let lastNonEmptyIdx = -1;
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    if (lines[i].trim().length > 0) {
      lastNonEmptyIdx = i;
      break;
    }
  }
  if (lastNonEmptyIdx <= 0) {
    return { body: trimmed, followUp: null };
  }
  const rawLastLine = lines[lastNonEmptyIdx].trim();
  const cleanedLast = rawLastLine
    .replace(/^[-*]\s+/, "")
    .replace(/^\*{1,2}|\*{1,2}$/g, "")
    .replace(FOLLOWUP_CITATION_RE, "")
    .replace(/\s+([?!.,])/g, "$1")
    .trim();
  if (!/^would you like to know\b/i.test(cleanedLast)) {
    return { body: trimmed, followUp: null };
  }
  const normalized = cleanedLast.endsWith("?") ? cleanedLast : `${cleanedLast}?`;
  const body = lines.slice(0, lastNonEmptyIdx).join("\n").trim();
  return { body: body || trimmed, followUp: normalized };
}

function toFollowUpPrompt(crossQuestion: string): string {
  const withoutPrefix = crossQuestion
    .replace(/^would you like to know\s+/i, "")
    .replace(/\?+$/, "")
    .trim();
  if (!withoutPrefix) return crossQuestion;
  return `Tell me ${withoutPrefix}.`;
}

export function ChatPanel({
  messages,
  isQuerying,
  indexedDocCount,
  theme,
  onToggleTheme,
  onSendQuestion,
  onStopStreaming,
  onNewChat,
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
      className={`w-full rounded-[var(--rb-r-xl)] border border-zinc-200 bg-white px-3.5 py-2.5 shadow-xs transition-colors focus-within:border-zinc-400 dark:border-white/[0.10] dark:bg-[#111113] dark:shadow-none dark:focus-within:border-white/25 ${
        compactMargin ? "" : "mx-auto max-w-3xl"
      }`}
    >
      <div className="flex items-start gap-2">
        <textarea
          rows={1}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Ask anything about your documents…"
          className="max-h-36 min-h-[36px] flex-1 resize-none bg-transparent py-1 text-sm text-zinc-950 placeholder:text-zinc-400 focus:outline-none dark:text-zinc-100 dark:placeholder:text-zinc-500"
        />

        {input.length > 0 && !isQuerying && (
          <button
            type="button"
            onClick={() => setInput("")}
            title="Clear input"
            aria-label="Clear input"
            className="mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-[var(--rb-r-xs)] text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-700 dark:text-zinc-500 dark:hover:bg-white/[0.08] dark:hover:text-zinc-200"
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
            className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[var(--rb-r-md)] bg-zinc-950 text-white transition hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200"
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
                ? "cursor-pointer bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200"
                : "cursor-not-allowed bg-zinc-100 text-zinc-400 dark:bg-white/[0.07] dark:text-zinc-600"
            }`}
          >
            <ArrowUp className="h-4 w-4 stroke-[2.2]" />
          </button>
        )}
      </div>
    </form>
  );

  return (
    <main className="flex min-h-0 flex-1 flex-col overflow-hidden bg-white dark:bg-[#09090b]">
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-zinc-200 bg-white px-6 dark:border-white/[0.08] dark:bg-[#09090b]">
        <div className="flex items-center gap-3">
          <h2 className="text-sm font-medium text-zinc-950 dark:text-zinc-100">Document Q&amp;A</h2>
          <span className="text-xs text-zinc-500">
            {indexedDocCount} document{indexedDocCount === 1 ? "" : "s"}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {(messages.length > 0 || indexedDocCount > 0) && (
            <button
              type="button"
              onClick={onNewChat}
              disabled={isQuerying}
              className="inline-flex h-8 items-center gap-1.5 rounded-[var(--rb-r-sm)] border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-100 hover:text-zinc-950 disabled:opacity-50 dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-zinc-300 dark:hover:bg-white/[0.08] dark:hover:text-white"
            >
              <SquarePen className="h-3.5 w-3.5" />
              New chat
            </button>
          )}
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === "light" ? "Switch to dark theme" : "Switch to light theme"}
            aria-pressed={theme === "dark"}
            className="inline-flex h-8 items-center gap-1.5 rounded-[var(--rb-r-sm)] border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-100 hover:text-zinc-950 dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-zinc-300 dark:hover:bg-white/[0.08] dark:hover:text-white"
          >
            {theme === "light" ? (
              <>
                <Moon className="h-3.5 w-3.5" />
                <span>Dark</span>
              </>
            ) : (
              <>
                <Sun className="h-3.5 w-3.5" />
                <span>Light</span>
              </>
            )}
          </button>
        </div>
      </header>

      <div
        ref={scrollContainerRef}
        className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-8"
      >
        <div className="mx-auto flex min-h-full max-w-3xl flex-col">
          {messages.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center py-8 text-center">
              <h3 className="text-xl font-medium tracking-tight text-zinc-950 dark:text-zinc-100">
                Ask your knowledge base
              </h3>
              <p className="mt-1.5 max-w-md text-xs text-zinc-500">
                {indexedDocCount > 0
                  ? "Ask a question directly below, or start with a quick prompt."
                  : "Upload a PDF, Word, PowerPoint, Excel, CSV, TXT, or Markdown file in the sidebar to begin."}
              </p>

              <div className="mt-6 w-full">{renderComposer(true)}</div>

              <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                {SUGGESTION_CHIPS.map((chip) => (
                  <button
                    key={chip.label}
                    type="button"
                    onClick={() => void onSendQuestion(chip.prompt)}
                    disabled={isQuerying}
                    className="inline-flex items-center gap-1.5 rounded-[var(--rb-r-md)] border border-zinc-200 bg-white px-3 py-1.5 text-xs text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-950 disabled:opacity-50 dark:border-white/[0.08] dark:bg-[#111113] dark:text-zinc-300 dark:hover:border-white/20 dark:hover:bg-zinc-900 dark:hover:text-zinc-100"
                  >
                    <FileText className="h-3 w-3 text-zinc-400 dark:text-zinc-500" />
                    <span>{chip.label}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-5 pb-6">
              {messages.map((entry) => {
                const parsed =
                  entry.role === "assistant" && !entry.isStreaming && !entry.isError
                    ? extractFollowUpQuestion(entry.content)
                    : { body: entry.content, followUp: null };

                return (
                  <div
                    key={entry.id}
                    className={`flex ${entry.role === "user" ? "justify-end" : "justify-start"}`}
                  >
                    {entry.role === "user" ? (
                      <div className="max-w-[78%] rounded-[var(--rb-r-lg)] border border-zinc-200 bg-zinc-100 px-3.5 py-2 text-sm leading-relaxed text-zinc-900 dark:border-white/[0.08] dark:bg-[#141417] dark:text-zinc-100">
                        <p className="whitespace-pre-wrap">{entry.content}</p>
                      </div>
                    ) : entry.isError ? (
                      <div className="max-w-[85%] rounded-[var(--rb-r-lg)] border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-200">
                        <p>{entry.content}</p>
                      </div>
                    ) : (
                      <div className="group w-full">
                        {entry.isStreaming && entry.content.length === 0 ? (
                          <div className="flex items-center gap-2 py-1 text-xs text-zinc-500 dark:text-zinc-400">
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-zinc-500 dark:text-zinc-400" />
                            <span>
                              {entry.stage === "generating"
                                ? "Writing response…"
                                : "Searching sources…"}
                            </span>
                          </div>
                        ) : (
                          <>
                            <FormattedAnswer
                              content={parsed.body}
                              chunks={entry.chunks}
                              isStreaming={entry.isStreaming}
                            />

                            {!entry.isStreaming && (
                              <div
                                className={`mt-2 flex items-center justify-start transition-opacity duration-150 ${
                                  copiedId === entry.id
                                    ? "opacity-100"
                                    : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() => void handleCopy(entry.id, entry.content)}
                                  className="inline-flex items-center gap-1 rounded-[var(--rb-r-xs)] px-2 py-1 text-[11px] text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-zinc-200"
                                >
                                  {copiedId === entry.id ? (
                                    <>
                                      <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                                      <span className="text-emerald-700 dark:text-emerald-300">
                                        Copied
                                      </span>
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

                            {!entry.isStreaming && parsed.followUp && (
                              <div className="mt-2.5 border-t border-zinc-200/80 pt-2.5 dark:border-white/[0.08]">
                                <button
                                  type="button"
                                  disabled={isQuerying}
                                  onClick={() =>
                                    void onSendQuestion(toFollowUpPrompt(parsed.followUp!))
                                  }
                                  className="group/followup inline-flex max-w-full cursor-pointer items-start gap-2 rounded-[var(--rb-r-md)] border border-zinc-200 bg-zinc-50 px-3 py-2 text-left text-xs text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-100 hover:text-zinc-950 disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-zinc-300 dark:hover:border-white/20 dark:hover:bg-white/[0.07] dark:hover:text-white"
                                >
                                  <CornerDownRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-400 transition group-hover/followup:text-zinc-700 dark:text-zinc-500 dark:group-hover/followup:text-zinc-200" />
                                  <span className="leading-relaxed">{parsed.followUp}</span>
                                </button>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {messages.length > 0 && (
        <div className="shrink-0 border-t border-zinc-200 bg-white px-4 py-3.5 sm:px-8 dark:border-white/[0.08] dark:bg-[#09090b]">
          {renderComposer()}
        </div>
      )}
    </main>
  );
}
