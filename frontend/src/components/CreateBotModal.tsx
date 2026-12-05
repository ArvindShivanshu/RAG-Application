import { useRef, useState } from "react";
import { Bot, Check, Copy, ExternalLink, FileText, Loader2, X } from "lucide-react";

import {
  createPersonalizedBot,
  extractErrorMessage,
  type PersonalizedBotResponse,
  uploadDocument,
} from "../api/client";
import { UploadDropPill, type UploadProgressState } from "./UploadDropPill";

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

interface CreateBotModalProps {
  open: boolean;
  onClose: () => void;
  onOpenBotChat?: (bot: PersonalizedBotResponse) => void;
}

export function CreateBotModal({ open, onClose, onOpenBotChat }: CreateBotModalProps) {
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

  if (!open) return null;

  const botUrl = createdBot
    ? `${window.location.origin}/?bot=${encodeURIComponent(createdBot.bot_id)}`
    : "";

  const resetAndClose = () => {
    if (isCreating) return;
    setSelectedFiles([]);
    setCustomTitle("");
    setIsDragging(false);
    setUploadProgress(null);
    setStatusText("");
    setError(null);
    setCreatedBot(null);
    setCopied(false);
    onClose();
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
        setStatusText(
          `Uploading & indexing ${file.name} (${i + 1}/${selectedFiles.length})…`
        );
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
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
      onClick={resetAndClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-bot-modal-title"
        className="w-full max-w-md rounded-[var(--rb-r-xl)] border border-zinc-200 bg-white p-5 shadow-xl dark:border-white/[0.1] dark:bg-[#111113]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--rb-r-md)] border border-zinc-200 bg-zinc-50 text-zinc-800 dark:border-white/[0.1] dark:bg-white/[0.06] dark:text-zinc-100">
              <Bot className="h-4 w-4" />
            </div>
            <div>
              <h3
                id="create-bot-modal-title"
                className="text-sm font-semibold text-zinc-950 dark:text-zinc-100"
              >
                Create personalized chatbot
              </h3>
              <p className="text-xs text-zinc-500">
                Upload a document and share a dedicated AI chatbot link.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            disabled={isCreating}
            aria-label="Close modal"
            className="flex h-7 w-7 items-center justify-center rounded-[var(--rb-r-sm)] text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-700 disabled:opacity-40 dark:hover:bg-white/[0.08] dark:hover:text-zinc-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {createdBot ? (
          <div className="mt-4 space-y-4">
            <div className="rounded-[var(--rb-r-lg)] border border-emerald-500/25 bg-emerald-500/[0.07] p-3">
              <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
                Chatbot ready: {createdBot.title}
              </p>
              <p className="mt-0.5 text-[11px] text-emerald-700/80 dark:text-emerald-300/80">
                Anyone with this link gets their own fresh chat grounded in{" "}
                {createdBot.doc_names.join(", ")}.
              </p>
            </div>

            <div>
              <label className="mb-1.5 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                Shareable chatbot link
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={botUrl}
                  onFocus={(e) => e.currentTarget.select()}
                  className="h-9 flex-1 rounded-[var(--rb-r-md)] border border-zinc-200 bg-zinc-50 px-3 text-xs text-zinc-800 focus:outline-none dark:border-white/[0.1] dark:bg-white/[0.04] dark:text-zinc-200"
                />
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[var(--rb-r-md)] bg-zinc-950 px-3 text-xs font-medium text-white transition hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200"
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

            <div className="flex items-center justify-end gap-2 pt-1">
              {onOpenBotChat && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenBotChat(createdBot);
                    resetAndClose();
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-[var(--rb-r-md)] border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-700 transition hover:bg-zinc-100 dark:border-white/[0.1] dark:bg-white/[0.04] dark:text-zinc-200 dark:hover:bg-white/[0.08]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Open chatbot
                </button>
              )}
              <button
                type="button"
                onClick={resetAndClose}
                className="inline-flex h-8 items-center rounded-[var(--rb-r-md)] bg-zinc-950 px-3.5 text-xs font-medium text-white transition hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-4 space-y-3.5">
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

            <UploadDropPill
              isDragging={isDragging}
              progress={uploadProgress}
              onClick={() => !isCreating && fileInputRef.current?.click()}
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
            />

            {selectedFiles.length > 0 && (
              <div className="max-h-32 space-y-1.5 overflow-y-auto">
                {selectedFiles.map((file, idx) => (
                  <div
                    key={`${file.name}-${idx}`}
                    className="flex items-center justify-between gap-2 rounded-[var(--rb-r-md)] border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-xs dark:border-white/[0.08] dark:bg-white/[0.03]"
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
                htmlFor="bot-title-input"
                className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400"
              >
                Chatbot title (optional)
              </label>
              <input
                id="bot-title-input"
                type="text"
                value={customTitle}
                disabled={isCreating}
                onChange={(e) => setCustomTitle(e.target.value)}
                placeholder="Auto-generated from document name"
                className="h-9 w-full rounded-[var(--rb-r-md)] border border-zinc-200 bg-white px-3 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-400 focus:outline-none dark:border-white/[0.1] dark:bg-white/[0.03] dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-white/[0.25]"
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

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={resetAndClose}
                disabled={isCreating}
                className="inline-flex h-8 items-center rounded-[var(--rb-r-md)] border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-700 transition hover:bg-zinc-100 disabled:opacity-50 dark:border-white/[0.1] dark:bg-white/[0.03] dark:text-zinc-300 dark:hover:bg-white/[0.08]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={selectedFiles.length === 0 || isCreating}
                onClick={() => void handleCreate()}
                className="inline-flex h-8 items-center gap-1.5 rounded-[var(--rb-r-md)] bg-zinc-950 px-3.5 text-xs font-medium text-white transition hover:bg-zinc-800 disabled:opacity-40 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200"
              >
                {isCreating ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Creating…
                  </>
                ) : (
                  "Create & get link"
                )}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
