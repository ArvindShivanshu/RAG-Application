import { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Bot,
  Check,
  Copy,
  CornerDownRight,
  FileText,
  ImagePlus,
  Loader2,
  Moon,
  PanelLeft,
  Plus,
  Share2,
  Square,
  SquarePen,
  Sun,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";

import type { ImageAttachment, UiChatEntry } from "../types/rag";
import { FILE_EXT_PATTERN, FormattedAnswer } from "./FormattedAnswer";
import { BlurText, CountUp, ShinyText, SpotlightCard, StarBorder } from "./InteractiveEffects";
import { ShareModal } from "./ShareModal";

const MAX_ATTACHED_IMAGES = 4;
const MAX_IMAGE_DIM = 1600;

async function readImageAttachment(file: File): Promise<ImageAttachment | null> {
  if (!file.type.startsWith("image/")) return null;
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

  if (file.size <= 1_200_000 && /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,/i.test(rawUrl)) {
    return {
      id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: file.name || "image.png",
      data_url: rawUrl,
    };
  }

  return await new Promise<ImageAttachment | null>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, MAX_IMAGE_DIM / Math.max(img.width, img.height, 1));
      const width = Math.max(1, Math.round(img.width * scale));
      const height = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(null);
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      resolve({
        id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: file.name || "image.jpg",
        data_url: canvas.toDataURL("image/jpeg", 0.88),
      });
    };
    img.onerror = () => resolve(null);
    img.src = rawUrl;
  });
}

const FOLLOWUP_CITATION_RE = new RegExp(`\\s*\\[[^\\]\\n]+\\.${FILE_EXT_PATTERN}\\]`, "gi");

function toSpeakableText(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(new RegExp(`\\[[^\\]\\n]+\\.${FILE_EXT_PATTERN}(?:\\s*\\|[^\\]\\n]+)?\\]`, "gi"), "")
    .replace(/[#*_`>~]/g, " ")
    .replace(/\$\$?([^$]+)\$\$?/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

const SEARCHING_PHRASES = [
  "Searching knowledge base…",
  "Scanning relevant sections…",
  "Matching source excerpts…",
];

const GENERATING_PHRASES = [
  "Analyzing context…",
  "Reasoning over sources…",
  "Synthesizing answer…",
];

function ThinkingStatus({ stage }: { stage?: "searching" | "generating" }) {
  const phrases = stage === "generating" ? GENERATING_PHRASES : SEARCHING_PHRASES;
  const [idx, setIdx] = useState(0);

  useEffect(() => {
    setIdx(0);
    const timer = window.setInterval(() => {
      setIdx((prev) => (prev + 1) % phrases.length);
    }, 1700);
    return () => window.clearInterval(timer);
  }, [stage, phrases.length]);

  return <ShinyText text={phrases[idx]} />;
}

interface ChatPanelProps {
  chatTitle: string;
  messages: UiChatEntry[];
  isQuerying: boolean;
  indexedDocCount: number;
  sidebarDocCount?: number;
  hasSidebarAlert?: boolean;
  showDesktopSidebarToggle?: boolean;
  theme: "light" | "dark";
  onToggleTheme: () => void;
  onOpenSidebar?: () => void;
  onSendQuestion: (question: string, images?: ImageAttachment[]) => Promise<void>;
  onStopStreaming: () => void;
  onNewChat: () => void;
  onCreateShareUrl?: (messageId?: string) => Promise<string | null>;
  onOpenCreateBot?: () => void;
  onUploadFiles?: (files: FileList | File[]) => Promise<void>;
  isUploading?: boolean;
  isSharedView?: boolean;
  onExitSharedView?: () => void;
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
  const isUnanswered =
    trimmed.toLowerCase().includes("i don't have enough information in the uploaded documents") ||
    /^(?:i\s+(?:don't|do\s+not|couldn't|could\s+not|can't|cannot)\s+(?:have|find|share|disclose|access|answer|reveal))/i.test(
      trimmed
    );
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
  const body = lines.slice(0, lastNonEmptyIdx).join("\n").trim();
  if (isUnanswered) {
    return { body: body || trimmed, followUp: null };
  }
  const normalized = cleanedLast.endsWith("?") ? cleanedLast : `${cleanedLast}?`;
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
  chatTitle,
  messages,
  isQuerying,
  indexedDocCount,
  sidebarDocCount = 0,
  hasSidebarAlert = false,
  showDesktopSidebarToggle = false,
  theme,
  onToggleTheme,
  onOpenSidebar,
  onSendQuestion,
  onStopStreaming,
  onNewChat,
  onCreateShareUrl,
  onOpenCreateBot,
  onUploadFiles,
  isUploading = false,
  isSharedView = false,
  onExitSharedView,
}: ChatPanelProps) {
  const [input, setInput] = useState("");
  const [pendingImages, setPendingImages] = useState<ImageAttachment[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);
  const [pendingFollowUpId, setPendingFollowUpId] = useState<string | null>(null);
  const followUpTimerRef = useRef<number | null>(null);
  const [shareModalTarget, setShareModalTarget] = useState<{
    open: boolean;
    messageId: string | null;
  }>({ open: false, messageId: null });
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
  }, [input]);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || messages.length === 0) {
      setShowScrollToBottom(false);
      return;
    }
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distanceFromBottom <= 200) {
      el.scrollTop = el.scrollHeight;
      setShowScrollToBottom(false);
    }
  }, [messages, isQuerying]);

  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollToBottom(distanceFromBottom > 160);
  };

  useEffect(() => {
    return () => {
      if (followUpTimerRef.current !== null) {
        window.clearTimeout(followUpTimerRef.current);
      }
    };
  }, []);

  const handleFollowUpClick = (entryId: string, followUpText: string) => {
    if (isQuerying || pendingFollowUpId !== null) return;
    setPendingFollowUpId(entryId);
    followUpTimerRef.current = window.setTimeout(() => {
      followUpTimerRef.current = null;
      setPendingFollowUpId(null);
      void onSendQuestion(toFollowUpPrompt(followUpText));
    }, 220);
  };

  const scrollToBottom = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    setShowScrollToBottom(false);
  };

  const appendImageFiles = async (files: FileList | File[]) => {
    const list = Array.from(files).filter((f) => f.type.startsWith("image/"));
    if (list.length === 0) return;
    const remaining = Math.max(0, MAX_ATTACHED_IMAGES - pendingImages.length);
    const loaded = (
      await Promise.all(list.slice(0, remaining).map((f) => readImageAttachment(f)))
    ).filter((item): item is ImageAttachment => item !== null);
    if (loaded.length > 0) {
      setPendingImages((prev) => [...prev, ...loaded].slice(0, MAX_ATTACHED_IMAGES));
    }
  };

  const handlePaste = (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = event.clipboardData?.items;
    if (!items) return;
    const imageFiles: File[] = [];
    for (const item of items) {
      if (item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) imageFiles.push(file);
      }
    }
    if (imageFiles.length > 0) {
      event.preventDefault();
      void appendImageFiles(imageFiles);
    }
  };

  const submitQuestion = async () => {
    const trimmed = input.trim();
    if ((!trimmed && pendingImages.length === 0) || isQuerying) return;
    const attached = pendingImages;
    setInput("");
    setPendingImages([]);
    await onSendQuestion(trimmed, attached);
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

  useEffect(() => {
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const handleSpeak = (id: string, text: string) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    if (speakingId === id) {
      setSpeakingId(null);
      return;
    }
    const cleanText = toSpeakableText(text);
    if (!cleanText) return;
    const utterance = new SpeechSynthesisUtterance(cleanText);
    utterance.rate = 1.0;
    utterance.onend = () => setSpeakingId((prev) => (prev === id ? null : prev));
    utterance.onerror = () => setSpeakingId((prev) => (prev === id ? null : prev));
    setSpeakingId(id);
    window.speechSynthesis.speak(utterance);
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
    <StarBorder className={`w-full ${compactMargin ? "" : "mx-auto max-w-3xl"}`}>
      <form
        onSubmit={handleSubmit}
        className="w-full rounded-[calc(var(--rb-r-xl)-1.5px)] bg-white px-3.5 py-2.5 shadow-xs transition-all focus-within:ring-1 focus-within:ring-zinc-300 dark:bg-[#111113] dark:shadow-none dark:focus-within:ring-white/[0.14]"
      >
        {pendingImages.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-2">
            {pendingImages.map((img) => (
              <div
                key={img.id}
                className="group/img relative h-14 w-14 overflow-hidden rounded-[var(--rb-r-md)] border border-zinc-200 bg-zinc-50 dark:border-white/[0.10] dark:bg-zinc-900"
              >
                <img
                  src={img.data_url}
                  alt={img.name}
                  className="h-full w-full object-cover"
                />
                <button
                  type="button"
                  onClick={() =>
                    setPendingImages((prev) => prev.filter((item) => item.id !== img.id))
                  }
                  title="Remove image"
                  aria-label={`Remove ${img.name}`}
                  className="absolute top-1 right-1 flex h-4 w-4 items-center justify-center rounded-full bg-zinc-950/80 text-white transition hover:bg-zinc-950"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="flex items-start gap-2">
          <textarea
            ref={textareaRef}
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            placeholder="Ask anything about your documents or paste an image…"
            className="max-h-36 min-h-[36px] flex-1 resize-none bg-transparent py-1 text-base text-zinc-950 placeholder:text-zinc-400 focus:outline-none sm:text-sm dark:text-zinc-100 dark:placeholder:text-zinc-500"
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
          <div className="flex items-center gap-2.5">
            <input
              ref={imageInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              multiple
              onChange={(e) => {
                if (e.target.files) void appendImageFiles(e.target.files);
                e.target.value = "";
              }}
              className="hidden"
            />
            <button
              type="button"
              disabled={isQuerying || pendingImages.length >= MAX_ATTACHED_IMAGES}
              onClick={() => imageInputRef.current?.click()}
              title="Attach image (PNG, JPG, WEBP, GIF)"
              aria-label="Attach image"
              className="inline-flex h-7 items-center gap-1 rounded-[var(--rb-r-sm)] border border-zinc-200 bg-zinc-50 px-2 text-[11px] font-medium text-zinc-700 transition hover:bg-zinc-100 hover:text-zinc-950 disabled:opacity-40 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-zinc-300 dark:hover:bg-white/[0.08] dark:hover:text-white"
            >
              <ImagePlus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Image</span>
            </button>
            <span className="inline-flex items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 rounded-full ${indexedDocCount > 0 ? "bg-emerald-500" : "bg-zinc-300 dark:bg-zinc-600"}`}
              />
              {indexedDocCount} source{indexedDocCount === 1 ? "" : "s"} active
            </span>
          </div>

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
              disabled={!input.trim() && pendingImages.length === 0}
              title="Send question"
              aria-label="Send question"
              className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--rb-r-md)] transition ${input.trim() || pendingImages.length > 0
                ? "cursor-pointer bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200"
                : "cursor-not-allowed bg-zinc-100 text-zinc-400 dark:bg-white/[0.07] dark:text-zinc-600"
                }`}
            >
              <ArrowUp className="h-4 w-4 stroke-[2.2]" />
            </button>
          )}
        </div>
      </form>
    </StarBorder>
  );

  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-white dark:bg-[#09090b]">
      <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-zinc-200 bg-white px-3 sm:px-6 dark:border-white/[0.08] dark:bg-[#09090b]">
        <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
          {onOpenSidebar && (
            <button
              type="button"
              onClick={onOpenSidebar}
              aria-label="Open sources and chat history sidebar"
              title="Open sidebar"
              className={`relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--rb-r-sm)] border border-zinc-200 bg-white text-zinc-700 transition hover:bg-zinc-100 hover:text-zinc-950 dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-zinc-300 dark:hover:bg-white/[0.08] dark:hover:text-white ${showDesktopSidebarToggle ? "" : "md:hidden"
                }`}
            >
              <PanelLeft className="h-4 w-4" />
              {hasSidebarAlert && (
                <span
                  aria-hidden="true"
                  className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-rose-500 ring-2 ring-white dark:ring-[#09090b]"
                />
              )}
            </button>
          )}
          <div className="flex min-w-0 items-baseline gap-2 sm:gap-3">
            <h2
              title={chatTitle || "New chat"}
              className="truncate text-sm font-medium text-zinc-950 dark:text-zinc-100"
            >
              {chatTitle || "New chat"}
            </h2>
            <span className="shrink-0 text-[11px] text-zinc-500 sm:text-xs">
              <CountUp to={indexedDocCount} className="tabular-nums" />{" "}
              <span className="sm:hidden">{indexedDocCount === 1 ? "doc" : "docs"}</span>
              <span className="hidden sm:inline">
                document{indexedDocCount === 1 ? "" : "s"}
              </span>
            </span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {isSharedView ? (
            <>
              <span className="hidden rounded-full border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-[11px] font-medium text-zinc-600 sm:inline-flex dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-zinc-300">
                Shared · Read-only
              </span>
              {onExitSharedView && (
                <button
                  type="button"
                  onClick={onExitSharedView}
                  className="inline-flex h-8 items-center gap-1.5 rounded-[var(--rb-r-sm)] border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-100 hover:text-zinc-950 dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-zinc-200 dark:hover:bg-white/[0.08] dark:hover:text-white"
                >
                  <SquarePen className="h-3.5 w-3.5" />
                  <span>Start your own</span>
                </button>
              )}
            </>
          ) : (
            <>
              {onOpenCreateBot && (
                <button
                  type="button"
                  onClick={onOpenCreateBot}
                  title="Create personalized chatbot"
                  aria-label="Create personalized chatbot"
                  className="inline-flex h-8 items-center gap-1.5 rounded-[var(--rb-r-sm)] border border-zinc-200 bg-white px-2 text-xs font-medium text-zinc-700 transition hover:bg-zinc-100 hover:text-zinc-950 sm:px-2.5 dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-zinc-300 dark:hover:bg-white/[0.08] dark:hover:text-white"
                >
                  <Bot className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden sm:inline">Create chatbot</span>
                </button>
              )}
              {messages.length > 0 && !isQuerying && onCreateShareUrl && (
                <button
                  type="button"
                  onClick={() => setShareModalTarget({ open: true, messageId: null })}
                  title="Share conversation"
                  aria-label="Share chat"
                  className="inline-flex h-8 items-center gap-1.5 rounded-[var(--rb-r-sm)] border border-zinc-200 bg-white px-2 text-xs font-medium text-zinc-700 transition hover:bg-zinc-100 hover:text-zinc-950 sm:px-2.5 dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-zinc-300 dark:hover:bg-white/[0.08] dark:hover:text-white"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Share</span>
                </button>
              )}
              {(messages.length > 0 || indexedDocCount > 0) && (
                <button
                  type="button"
                  onClick={onNewChat}
                  disabled={isQuerying}
                  title="New chat"
                  aria-label="New chat"
                  className="inline-flex h-8 items-center gap-1.5 rounded-[var(--rb-r-sm)] border border-zinc-200 bg-white px-2 text-xs font-medium text-zinc-700 transition hover:bg-zinc-100 hover:text-zinc-950 disabled:opacity-50 sm:px-2.5 dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-zinc-300 dark:hover:bg-white/[0.08] dark:hover:text-white"
                >
                  <SquarePen className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">New chat</span>
                </button>
              )}
            </>
          )}
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === "light" ? "Switch to dark theme" : "Switch to light theme"}
            title={theme === "light" ? "Dark theme" : "Light theme"}
            aria-pressed={theme === "dark"}
            className="inline-flex h-8 items-center gap-1.5 rounded-[var(--rb-r-sm)] border border-zinc-200 bg-white px-2 text-xs font-medium text-zinc-700 transition hover:bg-zinc-100 hover:text-zinc-950 sm:px-2.5 dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-zinc-300 dark:hover:bg-white/[0.08] dark:hover:text-white"
          >
            {theme === "light" ? (
              <>
                <Moon className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Dark</span>
              </>
            ) : (
              <>
                <Sun className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Light</span>
              </>
            )}
          </button>
        </div>
      </header>

      <div className="relative min-h-0 flex-1 flex flex-col">
        <div
          ref={scrollContainerRef}
          onScroll={handleScroll}
          className="min-h-0 flex-1 overflow-y-auto px-3.5 py-4 sm:px-8 sm:py-5"
        >
        <div className="mx-auto flex min-h-full max-w-3xl flex-col">
          {messages.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center py-6 text-center sm:py-8">
              <h3 className="text-lg font-medium tracking-tight text-zinc-950 sm:text-xl dark:text-zinc-100">
                <BlurText text="Ask your Simplora Knowledge Base" />
              </h3>
              <p className="mt-1.5 max-w-md text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                {indexedDocCount > 0
                  ? "Ask a question directly below, or start with a quick prompt."
                  : "Upload a PDF, Word, PowerPoint, Excel, CSV, TXT, or Markdown file to begin."}
              </p>

              {indexedDocCount === 0 && (onUploadFiles || onOpenSidebar) && (
                <>
                  {onUploadFiles && (
                    <input
                      ref={docInputRef}
                      type="file"
                      multiple
                      accept=".pdf,.docx,.pptx,.xlsx,.csv,.tsv,.txt,.md,.markdown,.rst,.html,.htm,.json,.xml,.yaml,.yml,.log"
                      onChange={(e) => {
                        if (e.target.files) void onUploadFiles(e.target.files);
                        e.target.value = "";
                      }}
                      className="hidden"
                    />
                  )}
                  <button
                    type="button"
                    disabled={isUploading}
                    onClick={() => {
                      if (sidebarDocCount > 0 && onOpenSidebar) {
                        onOpenSidebar();
                      } else if (onUploadFiles) {
                        docInputRef.current?.click();
                      } else {
                        onOpenSidebar?.();
                      }
                    }}
                    className="mt-3.5 inline-flex items-center gap-1.5 rounded-[var(--rb-r-md)] border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-xs font-medium text-zinc-800 transition hover:bg-zinc-100 disabled:opacity-60 md:hidden dark:border-white/[0.10] dark:bg-white/[0.04] dark:text-zinc-200 dark:hover:bg-white/[0.08]"
                  >
                    {isUploading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Plus className="h-3.5 w-3.5" />
                    )}
                    {isUploading
                      ? "Uploading…"
                      : sidebarDocCount > 0
                        ? "Sources & chat history"
                        : "Add documents"}
                  </button>
                </>
              )}

              <div className="mt-5 w-full sm:mt-6">{renderComposer(true)}</div>

              {indexedDocCount > 0 && (
                <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                  {SUGGESTION_CHIPS.map((chip) => (
                    <SpotlightCard
                      key={chip.label}
                      onClick={() => void onSendQuestion(chip.prompt)}
                      disabled={isQuerying}
                      className="inline-flex items-center gap-1.5 rounded-[var(--rb-r-md)] border border-zinc-200 bg-white px-3 py-1.5 text-xs text-zinc-700 shadow-2xs transition hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-950 hover:shadow-xs disabled:opacity-50 dark:border-white/[0.08] dark:bg-[#111113] dark:text-zinc-300 dark:hover:border-white/20 dark:hover:bg-zinc-900 dark:hover:text-zinc-100"
                    >
                      <FileText className="h-3 w-3 text-zinc-400 dark:text-zinc-500" />
                      <span>{chip.label}</span>
                    </SpotlightCard>
                  ))}
                </div>
              )}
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
                      <div className="chat-msg-enter max-w-[88%] rounded-[var(--rb-r-lg)] border border-zinc-200 bg-zinc-100 px-3.5 py-2 text-sm leading-relaxed text-zinc-900 sm:max-w-[78%] dark:border-white/[0.08] dark:bg-[#141417] dark:text-zinc-100">
                        {entry.images && entry.images.length > 0 && (
                          <div className="mb-2 flex flex-wrap gap-2">
                            {entry.images.map((img) => (
                              <img
                                key={img.id}
                                src={img.data_url}
                                alt={img.name}
                                className="max-h-44 rounded-[var(--rb-r-md)] border border-zinc-200 object-contain dark:border-white/[0.08]"
                              />
                            ))}
                          </div>
                        )}
                        <p className="whitespace-pre-wrap break-words">{entry.content}</p>
                      </div>
                    ) : entry.isError ? (
                      <div className="max-w-[92%] rounded-[var(--rb-r-lg)] border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800 sm:max-w-[85%] dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-200">
                        <p className="break-words">{entry.content}</p>
                      </div>
                    ) : (
                      <div className="group min-w-0 w-full">
                        {entry.isStreaming && entry.content.length === 0 ? (
                          <div className="flex items-center gap-2 py-1 text-xs text-zinc-500 dark:text-zinc-400">
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-zinc-500 dark:text-zinc-400" />
                            <ThinkingStatus stage={entry.stage} />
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
                                className={`mt-2 flex items-center justify-start gap-0.5 transition-opacity duration-150 ${copiedId === entry.id || speakingId === entry.id
                                  ? "opacity-100"
                                  : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-70"
                                  }`}
                              >
                                <button
                                  type="button"
                                  onClick={() => void handleCopy(entry.id, entry.content)}
                                  title={copiedId === entry.id ? "Copied" : "Copy response"}
                                  aria-label={copiedId === entry.id ? "Copied" : "Copy response"}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--rb-r-xs)] text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-zinc-200"
                                >
                                  {copiedId === entry.id ? (
                                    <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                                  ) : (
                                    <Copy className="h-3.5 w-3.5" />
                                  )}
                                </button>

                                {typeof window !== "undefined" && "speechSynthesis" in window && (
                                  <button
                                    type="button"
                                    onClick={() => handleSpeak(entry.id, entry.content)}
                                    title={speakingId === entry.id ? "Stop reading" : "Read aloud"}
                                    aria-label={speakingId === entry.id ? "Stop reading" : "Read aloud"}
                                    className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--rb-r-xs)] text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-zinc-200"
                                  >
                                    {speakingId === entry.id ? (
                                      <VolumeX className="h-3.5 w-3.5 text-rose-500" />
                                    ) : (
                                      <Volume2 className="h-3.5 w-3.5" />
                                    )}
                                  </button>
                                )}

                                {!isSharedView && onCreateShareUrl && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setShareModalTarget({ open: true, messageId: entry.id })
                                    }
                                    title="Share response or conversation"
                                    aria-label="Share response or conversation"
                                    className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--rb-r-xs)] text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-zinc-200"
                                  >
                                    <Share2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            )}

                            {!isSharedView && !entry.isStreaming && parsed.followUp && (
                              <div className="mt-2.5 border-t border-zinc-200/80 pt-2.5 dark:border-white/[0.08]">
                                <button
                                  type="button"
                                  disabled={isQuerying || pendingFollowUpId !== null}
                                  onClick={() => handleFollowUpClick(entry.id, parsed.followUp!)}
                                  className={`group/followup inline-flex max-w-full cursor-pointer items-start gap-2 rounded-[var(--rb-r-md)] border px-3 py-2 text-left text-xs transition-all duration-200 disabled:cursor-not-allowed ${
                                    pendingFollowUpId === entry.id
                                      ? "scale-[0.985] border-zinc-400 bg-zinc-100 text-zinc-950 opacity-75 dark:border-white/25 dark:bg-white/[0.09] dark:text-white"
                                      : "border-zinc-200 bg-zinc-50 text-zinc-700 hover:border-zinc-300 hover:bg-zinc-100 hover:text-zinc-950 disabled:opacity-50 dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-zinc-300 dark:hover:border-white/20 dark:hover:bg-white/[0.07] dark:hover:text-white"
                                  }`}
                                >
                                  {pendingFollowUpId === entry.id ? (
                                    <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-zinc-600 dark:text-zinc-300" />
                                  ) : (
                                    <CornerDownRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-400 transition group-hover/followup:translate-x-0.5 group-hover/followup:text-zinc-700 dark:text-zinc-500 dark:group-hover/followup:text-zinc-200" />
                                  )}
                                  <span
                                    className={`leading-relaxed transition-transform duration-200 ${
                                      pendingFollowUpId === entry.id ? "translate-x-0.5" : ""
                                    }`}
                                  >
                                    {parsed.followUp}
                                  </span>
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

        {showScrollToBottom && messages.length > 0 && (
          <button
            type="button"
            onClick={scrollToBottom}
            aria-label="Jump to latest messages"
            title="Jump to latest"
            className="absolute bottom-3 left-1/2 z-10 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-zinc-200 bg-white/95 px-3 py-1.5 text-[11px] font-medium text-zinc-700 shadow-md backdrop-blur-xs transition hover:bg-zinc-50 hover:text-zinc-950 dark:border-white/[0.12] dark:bg-[#18181b]/95 dark:text-zinc-200 dark:hover:bg-zinc-800 dark:hover:text-white"
          >
            <ArrowDown className="h-3.5 w-3.5" />
            <span>Jump to latest</span>
          </button>
        )}
      </div>

      {messages.length > 0 && !isSharedView && (
        <div className="shrink-0 border-t border-zinc-200 bg-white px-3 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-8 sm:py-3.5 dark:border-white/[0.08] dark:bg-[#09090b]">
          {renderComposer()}
        </div>
      )}
      {onCreateShareUrl && (
        <ShareModal
          open={shareModalTarget.open}
          chatTitle={chatTitle}
          messages={messages}
          initialMessageId={shareModalTarget.messageId}
          onClose={() => setShareModalTarget({ open: false, messageId: null })}
          onCreateShareUrl={onCreateShareUrl}
        />
      )}
    </main>
  );
}
