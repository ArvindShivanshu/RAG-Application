import { useEffect, useRef, useState } from "react";
import { ArrowUp, Bot, Check, Copy, Loader2, Sparkles, Square, Trash2, User } from "lucide-react";
import { motion } from "motion/react";

import type { UiChatEntry } from "../types/rag";
import { FormattedAnswer } from "./FormattedAnswer";
import { SourceCitations } from "./SourceCitations";
import Aurora from "./ui/Aurora";
import BlurText from "./ui/BlurText";
import ShinyText from "./ui/ShinyText";
import SpotlightCard from "./ui/SpotlightCard";
import StarBorder from "./ui/StarBorder";

interface ChatPanelProps {
  messages: UiChatEntry[];
  isQuerying: boolean;
  indexedDocCount: number;
  onSendQuestion: (question: string) => Promise<void>;
  onStopStreaming: () => void;
  onClearChat: () => void;
}

const SAMPLE_PROMPTS = [
  "Summarize the main points from the uploaded documents.",
  "What key datasets, URLs, or sources are listed?",
  "Explain the core findings and cite the document filenames.",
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
    <main className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-[#06080f]">
      <div className="pointer-events-none absolute inset-0 overflow-hidden opacity-55">
        <Aurora
          colorStops={["#0ea5e9", "#6366f1", "#10b981"]}
          amplitude={0.9}
          blend={0.6}
          speed={0.45}
          height={0.55}
          opacity={0.42}
          mouseInteraction={false}
        />
      </div>
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#06080f]/30 via-[#06080f]/75 to-[#06080f]" />

      <header className="relative z-10 flex items-center justify-between border-b border-white/10 bg-slate-950/45 px-6 py-4 backdrop-blur-md">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-white">Document Q&amp;A</h2>
          <p className="text-xs text-slate-400">
            Grounded retrieval from {indexedDocCount} indexed document
            {indexedDocCount === 1 ? "" : "s"}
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

      <div className="relative z-10 flex-1 overflow-y-auto px-4 py-6 sm:px-8">
        <div className="mx-auto max-w-3xl space-y-6">
          {messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-14 text-center sm:py-20">
              <div className="mb-4 rounded-2xl border border-indigo-400/25 bg-indigo-500/15 p-3.5 text-indigo-300 shadow-[0_0_25px_rgba(99,102,241,0.25)]">
                <Sparkles className="h-6 w-6" />
              </div>

              <BlurText
                text="Ask your knowledge base"
                delay={65}
                animateBy="words"
                direction="top"
                trigger="load"
                className="justify-center text-2xl font-semibold tracking-tight text-white sm:text-3xl"
              />

              <p className="mt-3 max-w-md text-sm leading-relaxed text-slate-400">
                Responses stream in real time strictly from your top{" "}
                <span className="text-slate-200">pgvector</span> document matches, complete with
                expandable source citations.
              </p>

              <div className="mt-8 grid w-full max-w-2xl gap-3 sm:grid-cols-3">
                {SAMPLE_PROMPTS.map((prompt) => (
                  <SpotlightCard
                    key={prompt}
                    theme="dark"
                    spotlightColor="rgba(56, 189, 248, 0.2)"
                    intensity={0.9}
                    className="rounded-xl border border-white/10 bg-slate-900/75 text-left transition hover:border-sky-400/35"
                  >
                    <button
                      type="button"
                      onClick={() => void onSendQuestion(prompt)}
                      disabled={isQuerying}
                      className="h-full w-full p-3.5 text-left text-xs leading-relaxed text-slate-300 transition hover:text-white"
                    >
                      {prompt}
                    </button>
                  </SpotlightCard>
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
                  <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-indigo-400/30 bg-indigo-500/15 text-indigo-300 shadow-[0_0_15px_rgba(99,102,241,0.2)]">
                    <Bot className="h-4 w-4" />
                  </div>
                )}

                {entry.role === "user" ? (
                  <div className="max-w-[82%] rounded-2xl border border-indigo-400/20 bg-gradient-to-br from-indigo-600/90 to-sky-600/80 px-4 py-3 text-sm leading-relaxed text-white shadow-[0_8px_24px_-12px_rgba(56,189,248,0.5)]">
                    <p className="whitespace-pre-wrap">{entry.content}</p>
                  </div>
                ) : entry.isError ? (
                  <div className="max-w-[85%] rounded-2xl border border-rose-400/25 bg-rose-500/10 px-4 py-3 text-sm text-rose-200 backdrop-blur-md">
                    <p>{entry.content}</p>
                  </div>
                ) : (
                  <SpotlightCard
                    theme="dark"
                    spotlightColor="rgba(99, 102, 241, 0.14)"
                    intensity={0.75}
                    className="w-full max-w-[88%] rounded-2xl border border-white/10 bg-slate-900/75 px-4 py-3.5 backdrop-blur-md"
                  >
                    {entry.isStreaming && entry.content.length === 0 ? (
                      <div className="flex items-center gap-2.5 py-0.5 text-sm">
                        <Loader2 className="h-4 w-4 animate-spin text-sky-400" />
                        <ShinyText
                          text={
                            entry.stage === "generating"
                              ? "Synthesizing grounded answer…"
                              : "Searching vector database…"
                          }
                          color="#94a3b8"
                          shineColor="#38bdf8"
                          speed={1.8}
                        />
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

                        {!entry.isStreaming && (
                          <SourceCitations
                            sources={entry.sources ?? []}
                            chunks={entry.chunks ?? []}
                          />
                        )}
                      </>
                    )}
                  </SpotlightCard>
                )}

                {entry.role === "user" && (
                  <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/10 text-slate-200">
                    <User className="h-4 w-4" />
                  </div>
                )}
              </div>
            ))
          )}

          <div ref={bottomRef} />
        </div>
      </div>

      <div className="relative z-10 border-t border-white/10 bg-slate-950/60 px-4 py-4 backdrop-blur-xl sm:px-8">
        <div className="mx-auto max-w-3xl">
          <StarBorder
            as="div"
            theme="dark"
            color="#818cf8"
            trailColor="#38bdf8"
            backgroundColor="#0b1020"
            borderColor="rgba(255, 255, 255, 0.1)"
            radius={16}
            duration={4.5}
            thickness={1.4}
            hover="brighten"
            className="block w-full"
          >
            <form onSubmit={handleSubmit} className="flex w-full items-end gap-2 p-2 pl-3">
              <textarea
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Ask a question about your uploaded documents… (Enter to send)"
                className="max-h-40 min-h-[42px] flex-1 resize-none bg-transparent px-2 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
              />

              {isQuerying ? (
                <motion.button
                  type="button"
                  onClick={onStopStreaming}
                  whileHover={{ scale: 1.03 }}
                  whileTap={{ scale: 0.96 }}
                  transition={{ type: "spring", stiffness: 420, damping: 24 }}
                  className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-2 rounded-full border border-rose-400/35 bg-rose-500/15 px-4 text-xs font-semibold tracking-wide text-rose-200 shadow-[0_0_20px_-6px_rgba(244,63,94,0.45)] transition-colors hover:border-rose-400/55 hover:bg-rose-500/25"
                >
                  <Square className="h-3 w-3 animate-pulse fill-current" />
                  <span>Stop</span>
                </motion.button>
              ) : (
                <motion.button
                  type="submit"
                  disabled={!input.trim()}
                  whileHover={input.trim() ? { scale: 1.03 } : undefined}
                  whileTap={input.trim() ? { scale: 0.96 } : undefined}
                  transition={{ type: "spring", stiffness: 420, damping: 24 }}
                  className={`group relative inline-flex h-10 shrink-0 items-center gap-1.5 overflow-hidden rounded-full px-4 text-sm font-semibold transition-all duration-200 ${
                    input.trim()
                      ? "cursor-pointer bg-gradient-to-r from-sky-400 via-indigo-400 to-violet-400 text-slate-950 shadow-[inset_0_1px_1px_rgba(255,255,255,0.65),0_6px_24px_-4px_rgba(56,189,248,0.6)] hover:brightness-105"
                      : "cursor-not-allowed border border-white/10 bg-white/[0.05] text-slate-500"
                  }`}
                >
                  {input.trim() && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/2 -skew-x-12 bg-gradient-to-r from-transparent via-white/45 to-transparent transition-transform duration-500 group-hover:translate-x-[320%]"
                    />
                  )}
                  <span className="relative z-10 inline-flex items-center gap-1.5">
                    <span>Ask</span>
                    <span
                      className={`flex h-5 w-5 items-center justify-center rounded-full transition-transform duration-200 ${
                        input.trim()
                          ? "bg-slate-950/15 text-slate-950 group-hover:-translate-y-0.5"
                          : "bg-white/5 text-slate-500"
                      }`}
                    >
                      <ArrowUp className="h-3.5 w-3.5 stroke-[2.4]" />
                    </span>
                  </span>
                </motion.button>
              )}
            </form>
          </StarBorder>
        </div>
      </div>
    </main>
  );
}
