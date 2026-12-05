import { useRef, useState } from "react";
import {
  Bot,
  Check,
  Copy,
  ExternalLink,
  FileText,
  Loader2,
  MessageSquare,
  Moon,
  Plus,
  Sun,
  Trash2,
  Upload,
  UploadCloud,
  X,
} from "lucide-react";

import {
  createPersonalizedBot,
  extractErrorMessage,
  type PersonalizedBotResponse,
  uploadDocument,
} from "../api/client";
import type { ChatSession } from "../types/rag";
import type { UploadProgressState } from "./UploadDropPill";

const SUPPORTED_EXTENSIONS = new Set([
  ".pdf",
  ".docx",
  ".pptx",
  ".xlsx",
  ".csv",
  ".tsv",
  ".txt",
  ".md",
  ".markdown",
  ".html",
  ".htm",
  ".json",
  ".xml",
  ".yaml",
  ".yml",
]);

function isSupportedFile(filename: string): boolean {
  const idx = filename.lastIndexOf(".");
  if (idx === -1) return false;
  return SUPPORTED_EXTENSIONS.has(filename.slice(idx).toLowerCase());
}

interface CreateBotPageProps {
  theme: "light" | "dark";
  createdBots: ChatSession[];
  onToggleTheme: () => void;
  onBack: () => void;
  onBotCreated?: (bot: PersonalizedBotResponse) => void;
  onOpenBotChat?: (bot: PersonalizedBotResponse) => void;
  onSelectCreatedBot?: (chatId: string) => void;
  onDeleteCreatedBot?: (chatId: string) => void;
}

export function CreateBotPage({
  theme,
  createdBots,
  onToggleTheme,
  onBack,
  onBotCreated,
  onOpenBotChat,
  onSelectCreatedBot,
  onDeleteCreatedBot,
}: CreateBotPageProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [customTitle, setCustomTitle] = useState("");
  const [isCreating, setIsCreating] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<UploadProgressState | null>(null);
  const [statusText, setStatusText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [createdBot, setCreatedBot] = useState<PersonalizedBotResponse | null>(null);
  const [copied, setCopied] = useState(false);
  const [copiedHistoryId, setCopiedHistoryId] = useState<string | null>(null);

  const botUrl = createdBot
    ? `${window.location.origin}/?bot=${encodeURIComponent(createdBot.bot_id)}`
    : "";

  const resetForm = () => {
    if (isCreating) return;
    setSelectedFiles([]);
    setCustomTitle("");
    setIsDragging(false);
    setUploadProgress(null);
    setStatusText("");
    setError(null);
    setCreatedBot(null);
    setCopied(false);
  };

  const addFiles = (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    const invalid = incoming.filter((file) => !isSupportedFile(file.name));
    if (invalid.length > 0) {
      setError(
        `Unsupported file type: ${invalid.map((f) => f.name).join(", ")}. Upload PDF, DOCX, PPTX, XLSX, CSV, TXT, or Markdown.`
      );
    } else {
      setError(null);
    }
    const valid = incoming.filter((file) => isSupportedFile(file.name));
    if (valid.length > 0) {
      setSelectedFiles((prev) => {
        const existingNames = new Set(prev.map((f) => `${f.name}:${f.size}`));
        const unique = valid.filter((f) => !existingNames.has(`${f.name}:${f.size}`));
        return [...prev, ...unique].slice(0, 10);
      });
    }
  };

  const handleCreate = async () => {
    if (selectedFiles.length === 0 || isCreating) return;
    setIsCreating(true);
    setError(null);
    try {
      const uploadedIds: string[] = [];
      for (let i = 0; i < selectedFiles.length; i += 1) {
        const file = selectedFiles[i];
        setStatusText(`Uploading & indexing ${file.name} (${i + 1}/${selectedFiles.length})…`);
        setUploadProgress({ filename: file.name, percent: 10, phase: "uploading" });
        let networkPercent = 10;
        const progressTimer = window.setInterval(() => {
          setUploadProgress((prev) => {
            if (!prev || prev.phase !== "uploading" || prev.filename !== file.name) return prev;
            const next = Math.min(94, prev.percent + (prev.percent < 65 ? 5 : 2));
            return { ...prev, percent: Math.max(networkPercent, next) };
          });
        }, 220);

        try {
          const doc = await uploadDocument(file, (pct) => {
            networkPercent = Math.min(45, Math.max(10, Math.round(pct * 0.45)));
            setUploadProgress((prev) =>
              prev && prev.phase === "uploading" && prev.filename === file.name
                ? { ...prev, percent: Math.max(prev.percent, networkPercent) }
                : prev
            );
          });
          window.clearInterval(progressTimer);
          uploadedIds.push(doc.id);
        } catch (uploadErr) {
          window.clearInterval(progressTimer);
          throw uploadErr;
        }
      }

      const lastFile = selectedFiles[selectedFiles.length - 1];
      setUploadProgress({ filename: lastFile.name, percent: 100, phase: "completing" });
      setStatusText("Creating personalized chatbot link…");
      const bot = await createPersonalizedBot(uploadedIds, customTitle);
      onBotCreated?.(bot);
      setUploadProgress({ filename: lastFile.name, percent: 100, phase: "uploaded" });
      await new Promise((resolve) => window.setTimeout(resolve, 650));
      setCreatedBot(bot);
    } catch (err) {
      setUploadProgress(null);
      setError(extractErrorMessage(err));
    } finally {
      setIsCreating(false);
      setUploadProgress(null);
      setStatusText("");
    }
  };

  const handleCopy = async () => {
    if (!botUrl) return;
    try {
      await navigator.clipboard.writeText(botUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API may be blocked in restricted contexts
    }
  };

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-white text-zinc-950 dark:bg-[#09090b] dark:text-zinc-100">
      <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-zinc-200 bg-white px-3 sm:gap-3 sm:px-6 dark:border-white/[0.08] dark:bg-[#09090b]">
        <div className="flex min-w-0 items-center gap-2.5 sm:gap-4">
          <button
            type="button"
            onClick={onBack}
            disabled={isCreating}
            className="shrink-0 text-left text-sm font-semibold tracking-[-0.02em] text-zinc-950 transition hover:opacity-80 disabled:opacity-50 sm:text-[15px] dark:text-white"
          >
            <span className="sm:hidden">Simplora</span>
            <span className="hidden sm:inline">Simplora Knowledge Base</span>
          </button>

          <nav
            aria-label="Primary navigation"
            className="flex shrink-0 items-center gap-0.5 rounded-[var(--rb-r-md)] border border-zinc-200 bg-zinc-50 p-0.5 sm:gap-1 dark:border-white/[0.08] dark:bg-white/[0.03]"
          >
            <button
              type="button"
              onClick={onBack}
              disabled={isCreating}
              className="inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--rb-r-sm)] px-2 text-xs font-medium text-zinc-600 transition hover:text-zinc-950 disabled:opacity-50 sm:px-2.5 dark:text-zinc-400 dark:hover:text-white"
            >
              <MessageSquare className="h-3.5 w-3.5 shrink-0" />
              <span>Chats</span>
            </button>
            <span
              aria-current="page"
              className="inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--rb-r-sm)] bg-white px-2 text-xs font-medium text-zinc-950 shadow-xs sm:px-2.5 dark:bg-white/[0.1] dark:text-white"
            >
              <Bot className="h-3.5 w-3.5 shrink-0" />
              <span className="sm:hidden">Create</span>
              <span className="hidden sm:inline">Create chatbot</span>
            </span>
          </nav>
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === "light" ? "Switch to dark theme" : "Switch to light theme"}
          title={theme === "light" ? "Dark theme" : "Light theme"}
          aria-pressed={theme === "dark"}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[var(--rb-r-sm)] border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-100 hover:text-zinc-950 dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-zinc-300 dark:hover:bg-white/[0.08] dark:hover:text-white"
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
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-8 sm:py-8 lg:px-12">
        <div className="mx-auto w-full max-w-6xl space-y-8">
          <div className="flex items-start gap-4 border-b border-zinc-200 pb-6 dark:border-white/[0.08]">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[var(--rb-r-lg)] border border-zinc-200 bg-zinc-50 text-zinc-800 dark:border-white/[0.1] dark:bg-white/[0.05] dark:text-zinc-100">
              <Bot className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-100">
                Create personalized chatbot
              </h1>
              <p className="mt-1 max-w-2xl text-sm leading-relaxed text-zinc-500">
                Upload one or more documents to build a dedicated AI chatbot. Anyone with the
                shareable link gets their own prompt-only chat grounded in these sources.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:items-start">
            <section className="lg:col-span-7">
              <h2 className="mb-4 text-sm font-semibold text-zinc-950 dark:text-zinc-100">
                Configure chatbot
              </h2>

          {createdBot ? (
            <div className="space-y-5">
              <div className="rounded-[var(--rb-r-lg)] border border-emerald-500/25 bg-emerald-500/[0.07] p-4">
                <p className="text-sm font-medium text-emerald-700 dark:text-emerald-300">
                  Chatbot ready: {createdBot.title}
                </p>
                <p className="mt-1 text-xs text-emerald-700/85 dark:text-emerald-300/85">
                  Grounded in {createdBot.doc_names.join(", ")}. Recipients can only ask questions
                  and cannot modify or upload files.
                </p>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Shareable chatbot link
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={botUrl}
                    onFocus={(e) => e.currentTarget.select()}
                    className="h-10 flex-1 rounded-[var(--rb-r-md)] border border-zinc-200 bg-zinc-50 px-3 text-xs text-zinc-800 focus:outline-none dark:border-white/[0.1] dark:bg-white/[0.04] dark:text-zinc-200"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopy()}
                    className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-[var(--rb-r-md)] bg-zinc-950 px-3.5 text-xs font-medium text-white transition hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200"
                  >
                    {copied ? (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copy link
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <button
                  type="button"
                  onClick={resetForm}
                  className="inline-flex h-9 items-center gap-1.5 rounded-[var(--rb-r-md)] border border-zinc-200 bg-white px-3.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-100 dark:border-white/[0.1] dark:bg-white/[0.03] dark:text-zinc-200 dark:hover:bg-white/[0.08]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Create another
                </button>
                {onOpenBotChat && (
                  <button
                    type="button"
                    onClick={() => onOpenBotChat(createdBot)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-[var(--rb-r-md)] bg-zinc-950 px-4 text-xs font-medium text-white transition hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Open chatbot
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".pdf,.docx,.pptx,.xlsx,.csv,.tsv,.txt,.md,.markdown,.html,.htm,.json,.xml,.yaml,.yml"
                onChange={(e) => {
                  if (e.target.files) addFiles(e.target.files);
                  e.target.value = "";
                }}
                className="hidden"
              />

              <div
                role="button"
                tabIndex={0}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (!isCreating) setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  if (!isCreating && e.dataTransfer.files) addFiles(e.dataTransfer.files);
                }}
                onClick={() => !isCreating && fileInputRef.current?.click()}
                onKeyDown={(e) => {
                  if ((e.key === "Enter" || e.key === " ") && !isCreating) {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                className={`relative flex min-h-[176px] cursor-pointer flex-col items-center justify-center overflow-hidden rounded-[var(--rb-r-lg)] border px-4 py-8 text-center transition-all duration-300 ${
                  uploadProgress?.phase === "completing" || uploadProgress?.phase === "uploaded"
                    ? "border-emerald-500 bg-emerald-600 text-white shadow-[0_6px_20px_rgba(22,163,74,0.28)]"
                    : uploadProgress?.phase === "uploading"
                      ? "border-zinc-300 bg-zinc-50/70 dark:border-white/[0.18] dark:bg-white/[0.03]"
                      : isDragging
                        ? "scale-[1.01] border-dashed border-zinc-900 bg-zinc-100/80 dark:border-white/45 dark:bg-white/[0.06]"
                        : "border-dashed border-zinc-300 bg-zinc-50/70 hover:border-zinc-400 hover:bg-zinc-100/70 dark:border-white/[0.14] dark:bg-white/[0.02] dark:hover:border-white/[0.25] dark:hover:bg-white/[0.05]"
                }`}
              >
                {uploadProgress?.phase === "uploading" && (
                  <div
                    className="pointer-events-none absolute inset-y-0 left-0 bg-zinc-200/70 transition-[width] duration-300 ease-out dark:bg-white/[0.09]"
                    style={{ width: `${Math.max(4, uploadProgress.percent)}%` }}
                  />
                )}

                {uploadProgress?.phase === "uploaded" ? (
                  <div className="relative z-10 flex flex-col items-center gap-1.5 text-white">
                    <div className="flex h-9 w-9 items-center justify-center rounded-full bg-white/20">
                      <Check className="h-4.5 w-4.5 stroke-[2.5]" />
                    </div>
                    <p className="text-xs font-semibold">Uploaded & indexed</p>
                  </div>
                ) : uploadProgress?.phase === "completing" ? (
                  <div className="upload-cloud-pop relative z-10 flex flex-col items-center gap-1.5 text-white">
                    <UploadCloud className="h-6 w-6" />
                    <p className="text-xs font-medium">Finalizing chatbot…</p>
                  </div>
                ) : uploadProgress?.phase === "uploading" ? (
                  <div className="relative z-10 flex w-full max-w-xs flex-col items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-zinc-700 tabular-nums dark:text-zinc-200">
                      {uploadProgress.percent}%
                    </span>
                    <p className="w-full truncate text-xs font-medium text-zinc-800 dark:text-zinc-200">
                      {uploadProgress.filename}
                    </p>
                  </div>
                ) : (
                  <div className="relative z-10 flex flex-col items-center">
                    <Upload className="h-5 w-5 text-zinc-500 dark:text-zinc-400" />
                    <p className="mt-2.5 text-xs font-medium text-zinc-800 dark:text-zinc-200">
                      {isDragging
                        ? "Drop document(s) to attach"
                        : "Click to upload or drag & drop document(s)"}
                    </p>
                    <p className="mt-1 text-[11px] text-zinc-500">
                      PDF, DOCX, PPTX, XLSX, CSV, TXT, or Markdown
                    </p>
                  </div>
                )}
              </div>

              {selectedFiles.length > 0 && (
                <div className="max-h-40 space-y-1.5 overflow-y-auto">
                  {selectedFiles.map((file, idx) => (
                    <div
                      key={`${file.name}-${idx}`}
                      className="flex items-center justify-between gap-2 rounded-[var(--rb-r-md)] border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs dark:border-white/[0.08] dark:bg-white/[0.03]"
                    >
                      <span className="flex min-w-0 items-center gap-2 text-zinc-800 dark:text-zinc-200">
                        <FileText className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                        <span className="truncate">{file.name}</span>
                      </span>
                      <button
                        type="button"
                        disabled={isCreating}
                        onClick={() =>
                          setSelectedFiles((prev) => prev.filter((_, i) => i !== idx))
                        }
                        aria-label={`Remove ${file.name}`}
                        className="shrink-0 text-zinc-400 hover:text-zinc-700 disabled:opacity-40 dark:hover:text-zinc-200"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div>
                <label
                  htmlFor="create-bot-page-title"
                  className="mb-1.5 block text-xs font-medium text-zinc-600 dark:text-zinc-400"
                >
                  Chatbot title (optional)
                </label>
                <input
                  id="create-bot-page-title"
                  type="text"
                  value={customTitle}
                  disabled={isCreating}
                  onChange={(e) => setCustomTitle(e.target.value)}
                  placeholder="Auto-generated from document name"
                  className="h-10 w-full rounded-[var(--rb-r-md)] border border-zinc-200 bg-white px-3 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-400 focus:outline-none dark:border-white/[0.1] dark:bg-white/[0.03] dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-white/[0.25]"
                />
              </div>

              {error && (
                <p className="rounded-[var(--rb-r-md)] border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-400">
                  {error}
                </p>
              )}

              {statusText && (
                <div className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>{statusText}</span>
                </div>
              )}

              <div className="flex items-center justify-start pt-1">
                <button
                  type="button"
                  disabled={selectedFiles.length === 0 || isCreating}
                  onClick={() => void handleCreate()}
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-[var(--rb-r-md)] bg-zinc-950 px-5 text-xs font-medium text-white transition hover:bg-zinc-800 disabled:opacity-40 sm:w-auto dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200"
                >
                  {isCreating ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Creating…
                    </>
                  ) : (
                    <>
                      <Bot className="h-3.5 w-3.5" />
                      Create personalized chatbot
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
            </section>

            <section className="border-t border-zinc-200 pt-6 lg:col-span-5 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-8 dark:border-white/[0.08]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-100">
                  Your personalized chatbots
                </h2>
                <span className="rounded-[var(--rb-r-xs)] bg-zinc-200/80 px-1.5 py-0.5 font-mono text-[10px] text-zinc-800 dark:bg-white/[0.06] dark:text-zinc-300">
                  {createdBots.length}
                </span>
              </div>
            </div>

            {createdBots.length === 0 ? (
              <p className="mt-3 text-xs text-zinc-500">
                No personalized chatbots created yet. Upload a document above to create your first
                shareable chatbot.
              </p>
            ) : (
              <div className="mt-4 space-y-2.5">
                {createdBots.map((botChat) => {
                  const shareLink = botChat.botId
                    ? `${window.location.origin}/?bot=${encodeURIComponent(botChat.botId)}`
                    : "";
                  const isCopied = copiedHistoryId === botChat.id;
                  return (
                    <div
                      key={botChat.id}
                      className="flex flex-col gap-2.5 rounded-[var(--rb-r-lg)] border border-zinc-200 bg-zinc-50/70 p-3.5 sm:flex-row sm:items-center sm:justify-between dark:border-white/[0.08] dark:bg-white/[0.02]"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <Bot className="h-3.5 w-3.5 shrink-0 text-zinc-500 dark:text-zinc-400" />
                          <p className="truncate text-xs font-semibold text-zinc-950 dark:text-zinc-100">
                            {botChat.title}
                          </p>
                        </div>
                        {botChat.botDocNames && botChat.botDocNames.length > 0 && (
                          <p className="mt-1 truncate text-[11px] text-zinc-500">
                            {botChat.botDocNames.join(", ")}
                          </p>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {shareLink && (
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard?.writeText(shareLink);
                              setCopiedHistoryId(botChat.id);
                              window.setTimeout(() => setCopiedHistoryId(null), 1800);
                            }}
                            className="inline-flex h-8 items-center gap-1 rounded-[var(--rb-r-sm)] border border-zinc-200 bg-white px-2.5 text-[11px] font-medium text-zinc-700 transition hover:bg-zinc-100 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-zinc-200 dark:hover:bg-white/[0.08]"
                          >
                            {isCopied ? (
                              <>
                                <Check className="h-3 w-3 text-emerald-500" />
                                Copied
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                Copy link
                              </>
                            )}
                          </button>
                        )}
                        {onSelectCreatedBot && (
                          <button
                            type="button"
                            onClick={() => onSelectCreatedBot(botChat.id)}
                            className="inline-flex h-8 items-center gap-1 rounded-[var(--rb-r-sm)] bg-zinc-950 px-2.5 text-[11px] font-medium text-white transition hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200"
                          >
                            <ExternalLink className="h-3 w-3" />
                            Open
                          </button>
                        )}
                        {onDeleteCreatedBot && (
                          <button
                            type="button"
                            onClick={() => onDeleteCreatedBot(botChat.id)}
                            title={`Remove ${botChat.title}`}
                            aria-label={`Remove ${botChat.title}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--rb-r-sm)] border border-zinc-200 bg-white text-zinc-400 transition hover:bg-zinc-100 hover:text-rose-600 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-zinc-500 dark:hover:bg-white/[0.08] dark:hover:text-rose-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
