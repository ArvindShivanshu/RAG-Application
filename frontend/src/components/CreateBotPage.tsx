import { useRef, useState } from "react";
import {
  Check,
  Copy,
  ExternalLink,
  FileText,
  Loader2,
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
      <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-zinc-200 bg-white px-4 sm:px-6 dark:border-white/[0.08] dark:bg-[#09090b]">
        <div className="flex min-w-0 items-center gap-4 sm:gap-6">
          <button
            type="button"
            onClick={onBack}
            disabled={isCreating}
            className="shrink-0 text-left text-sm font-semibold tracking-[-0.02em] text-zinc-950 transition hover:opacity-80 disabled:opacity-50 dark:text-white"
          >
            <span className="sm:hidden">Simplora</span>
            <span className="hidden sm:inline">Simplora Knowledge Base</span>
          </button>

          <nav aria-label="Primary navigation" className="flex shrink-0 items-center gap-4">
            <button
              type="button"
              onClick={onBack}
              disabled={isCreating}
              className="whitespace-nowrap text-xs font-medium text-zinc-500 transition hover:text-zinc-950 disabled:opacity-50 dark:text-zinc-400 dark:hover:text-white"
            >
              Chats
            </button>
            <span
              aria-current="page"
              className="whitespace-nowrap border-b border-zinc-950 py-1 text-xs font-medium text-zinc-950 dark:border-white dark:text-white"
            >
              Create chatbot
            </span>
          </nav>
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === "light" ? "Switch to dark theme" : "Switch to light theme"}
          title={theme === "light" ? "Dark theme" : "Light theme"}
          aria-pressed={theme === "dark"}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--rb-r-sm)] text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-white/[0.08] dark:hover:text-white"
        >
          {theme === "light" ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
        </button>
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto px-4 py-8 sm:px-6 sm:py-12">
        <div className="mx-auto w-full max-w-lg space-y-10">
          <section className="space-y-5">
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-zinc-950 dark:text-zinc-100">
                Create personalized chatbot
              </h1>
              <p className="mt-1 text-xs text-zinc-500">
                Upload a document to generate a prompt-only shareable chatbot link.
              </p>
            </div>

            {createdBot ? (
              <div className="space-y-4">
                <div className="rounded-[var(--rb-r-md)] border border-emerald-500/25 bg-emerald-500/[0.06] px-3.5 py-3">
                  <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
                    {createdBot.title} is ready
                  </p>
                  <p className="mt-0.5 text-[11px] text-emerald-700/80 dark:text-emerald-300/80">
                    {createdBot.doc_names.join(", ")}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={botUrl}
                    onFocus={(e) => e.currentTarget.select()}
                    className="h-9 flex-1 rounded-[var(--rb-r-md)] border border-zinc-200 bg-zinc-50 px-3 text-xs text-zinc-800 focus:outline-none dark:border-white/[0.1] dark:bg-white/[0.03] dark:text-zinc-200"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopy()}
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[var(--rb-r-md)] bg-zinc-950 px-3 text-xs font-medium text-white transition hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200"
                  >
                    {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copied ? "Copied" : "Copy"}</span>
                  </button>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <button
                    type="button"
                    onClick={resetForm}
                    className="inline-flex items-center gap-1 text-xs font-medium text-zinc-500 transition hover:text-zinc-950 dark:hover:text-zinc-200"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Create another
                  </button>
                  {onOpenBotChat && (
                    <button
                      type="button"
                      onClick={() => onOpenBotChat(createdBot)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-[var(--rb-r-md)] border border-zinc-200 px-3 text-xs font-medium text-zinc-800 transition hover:bg-zinc-100 dark:border-white/[0.1] dark:text-zinc-200 dark:hover:bg-white/[0.06]"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Open chat
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-4">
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
                  className={`relative flex min-h-[120px] cursor-pointer flex-col items-center justify-center overflow-hidden rounded-[var(--rb-r-lg)] border px-4 py-5 text-center transition-all duration-300 ${
                    uploadProgress?.phase === "completing" || uploadProgress?.phase === "uploaded"
                      ? "border-emerald-500 bg-emerald-600 text-white"
                      : uploadProgress?.phase === "uploading"
                        ? "border-zinc-300 bg-zinc-50/70 dark:border-white/[0.18] dark:bg-white/[0.03]"
                        : isDragging
                          ? "border-dashed border-zinc-900 bg-zinc-100/80 dark:border-white/45 dark:bg-white/[0.06]"
                          : "border-dashed border-zinc-300 bg-transparent hover:border-zinc-400 hover:bg-zinc-50/60 dark:border-white/[0.12] dark:hover:border-white/[0.22] dark:hover:bg-white/[0.02]"
                  }`}
                >
                  {uploadProgress?.phase === "uploading" && (
                    <div
                      className="pointer-events-none absolute inset-y-0 left-0 bg-zinc-200/70 transition-[width] duration-300 ease-out dark:bg-white/[0.09]"
                      style={{ width: `${Math.max(4, uploadProgress.percent)}%` }}
                    />
                  )}

                  {uploadProgress?.phase === "uploaded" ? (
                    <div className="relative z-10 flex items-center gap-2 text-xs font-medium text-white">
                      <Check className="h-4 w-4 stroke-[2.5]" />
                      <span>Uploaded</span>
                    </div>
                  ) : uploadProgress?.phase === "completing" ? (
                    <div className="upload-cloud-pop relative z-10 flex items-center gap-2 text-xs font-medium text-white">
                      <UploadCloud className="h-4 w-4" />
                      <span>Finalizing…</span>
                    </div>
                  ) : uploadProgress?.phase === "uploading" ? (
                    <div className="relative z-10 flex w-full max-w-xs items-center justify-between gap-3 text-xs">
                      <span className="truncate text-zinc-700 dark:text-zinc-200">
                        {uploadProgress.filename}
                      </span>
                      <span className="font-mono font-medium text-zinc-600 tabular-nums dark:text-zinc-300">
                        {uploadProgress.percent}%
                      </span>
                    </div>
                  ) : (
                    <div className="relative z-10 flex flex-col items-center">
                      <Upload className="h-4 w-4 text-zinc-400" />
                      <p className="mt-2 text-xs text-zinc-700 dark:text-zinc-300">
                        {isDragging ? "Drop to attach" : "Drop file or click to upload"}
                      </p>
                      <p className="mt-0.5 text-[11px] text-zinc-400 dark:text-zinc-500">
                        PDF, DOCX, PPTX, XLSX, CSV, TXT, MD
                      </p>
                    </div>
                  )}
                </div>

                {selectedFiles.length > 0 && (
                  <div className="space-y-1">
                    {selectedFiles.map((file, idx) => (
                      <div
                        key={`${file.name}-${idx}`}
                        className="flex items-center justify-between gap-2 rounded-[var(--rb-r-md)] border border-zinc-200 px-2.5 py-1.5 text-xs dark:border-white/[0.08]"
                      >
                        <span className="flex min-w-0 items-center gap-2 text-zinc-700 dark:text-zinc-200">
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

                <input
                  id="create-bot-page-title"
                  type="text"
                  value={customTitle}
                  disabled={isCreating}
                  onChange={(e) => setCustomTitle(e.target.value)}
                  placeholder="Chatbot title (optional)"
                  className="h-9 w-full rounded-[var(--rb-r-md)] border border-zinc-200 bg-transparent px-3 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-400 focus:outline-none dark:border-white/[0.1] dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-white/[0.25]"
                />

                {error && (
                  <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>
                )}

                {statusText && (
                  <div className="flex items-center gap-2 text-xs text-zinc-500">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>{statusText}</span>
                  </div>
                )}

                <button
                  type="button"
                  disabled={selectedFiles.length === 0 || isCreating}
                  onClick={() => void handleCreate()}
                  className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-[var(--rb-r-md)] bg-zinc-950 px-4 text-xs font-medium text-white transition hover:bg-zinc-800 disabled:opacity-40 sm:w-auto dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200"
                >
                  {isCreating ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Creating…
                    </>
                  ) : (
                    "Create link"
                  )}
                </button>
              </div>
            )}
          </section>

          {createdBots.length > 0 && (
            <section className="border-t border-zinc-200 pt-6 dark:border-white/[0.08]">
              <h2 className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                Created chatbots ({createdBots.length})
              </h2>
              <div className="mt-3 divide-y divide-zinc-200 dark:divide-white/[0.06]">
                {createdBots.map((botChat) => {
                  const shareLink = botChat.botId
                    ? `${window.location.origin}/?bot=${encodeURIComponent(botChat.botId)}`
                    : "";
                  const isCopied = copiedHistoryId === botChat.id;
                  return (
                    <div
                      key={botChat.id}
                      className="flex items-center justify-between gap-3 py-3"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-medium text-zinc-900 dark:text-zinc-100">
                          {botChat.title}
                        </p>
                        {botChat.botDocNames && botChat.botDocNames.length > 0 && (
                          <p className="mt-0.5 truncate text-[11px] text-zinc-500">
                            {botChat.botDocNames.join(", ")}
                          </p>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        {shareLink && (
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard?.writeText(shareLink);
                              setCopiedHistoryId(botChat.id);
                              window.setTimeout(() => setCopiedHistoryId(null), 1800);
                            }}
                            title="Copy shareable link"
                            aria-label={`Copy link for ${botChat.title}`}
                            className="inline-flex h-7 items-center gap-1 rounded-[var(--rb-r-sm)] px-2 text-[11px] font-medium text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-white"
                          >
                            {isCopied ? (
                              <Check className="h-3.5 w-3.5 text-emerald-500" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                            <span className="hidden sm:inline">{isCopied ? "Copied" : "Copy"}</span>
                          </button>
                        )}
                        {onSelectCreatedBot && (
                          <button
                            type="button"
                            onClick={() => onSelectCreatedBot(botChat.id)}
                            title="Open chatbot"
                            aria-label={`Open ${botChat.title}`}
                            className="inline-flex h-7 items-center gap-1 rounded-[var(--rb-r-sm)] px-2 text-[11px] font-medium text-zinc-700 transition hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-300 dark:hover:bg-white/[0.06] dark:hover:text-white"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                            <span>Open</span>
                          </button>
                        )}
                        {onDeleteCreatedBot && (
                          <button
                            type="button"
                            onClick={() => onDeleteCreatedBot(botChat.id)}
                            title={`Remove ${botChat.title}`}
                            aria-label={`Remove ${botChat.title}`}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--rb-r-sm)] text-zinc-400 transition hover:bg-zinc-100 hover:text-rose-600 dark:text-zinc-500 dark:hover:bg-white/[0.06] dark:hover:text-rose-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      </main>
    </div>
  );
}
