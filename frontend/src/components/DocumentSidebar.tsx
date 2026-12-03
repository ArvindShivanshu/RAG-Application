import { useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Database,
  FileCode2,
  FileText,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";

import type { DocumentRecord, HealthStatus } from "../types/rag";

interface DocumentSidebarProps {
  documents: DocumentRecord[];
  uploadingFiles: string[];
  loadingDocs: boolean;
  deletingDocId: string | null;
  clearingDocs: boolean;
  health: HealthStatus | null;
  uploadError: string | null;
  onDismissError: () => void;
  onUploadFiles: (files: FileList | File[]) => Promise<void>;
  onDeleteDocument: (documentId: string) => Promise<void>;
  onClearDocuments: () => Promise<void>;
  onRefresh: () => Promise<void>;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function FileTypeIcon({ filename }: { filename: string }) {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".md")) {
    return <FileCode2 className="h-3.5 w-3.5 shrink-0 text-zinc-400" />;
  }
  if (lower.endsWith(".pdf")) {
    return <FileText className="h-3.5 w-3.5 shrink-0 text-zinc-400" />;
  }
  return <FileText className="h-3.5 w-3.5 shrink-0 text-zinc-400" />;
}

function StatusBadge({ status }: { status: string }) {
  if (status === "indexed") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-[var(--rb-r-xs)] border border-white/[0.08] bg-white/[0.04] px-1.5 py-0.5 text-[10px] font-medium text-emerald-400">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
        Indexed
      </span>
    );
  }
  if (status === "pending" || status === "processing") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-[var(--rb-r-xs)] border border-white/[0.08] bg-white/[0.04] px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-400" />
        {status === "pending" ? "Pending" : "Indexing"}
      </span>
    );
  }
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-[var(--rb-r-xs)] border border-rose-500/20 bg-rose-500/10 px-1.5 py-0.5 text-[10px] font-medium text-rose-300">
      Failed
    </span>
  );
}

export function DocumentSidebar({
  documents,
  uploadingFiles,
  loadingDocs,
  deletingDocId,
  clearingDocs,
  health,
  uploadError,
  onDismissError,
  onUploadFiles,
  onDeleteDocument,
  onClearDocuments,
  onRefresh,
}: DocumentSidebarProps) {
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = async (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
    if (event.dataTransfer.files && event.dataTransfer.files.length > 0) {
      await onUploadFiles(event.dataTransfer.files);
    }
  };

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (files && files.length > 0) {
      await onUploadFiles(files);
    }
    event.target.value = "";
  };

  const aiReady = health ? (health.ai_configured ?? health.openai_configured) : true;
  const activeProvider = health?.llm_provider === "openai" ? "OpenAI" : "Gemini";
  const missingKeyVar = health?.llm_provider === "openai" ? "OPENAI_API_KEY" : "GEMINI_API_KEY";

  return (
    <aside className="flex max-h-[45vh] w-full shrink-0 flex-col border-b border-white/[0.08] bg-[#0a0a0c] md:h-full md:max-h-none md:w-72 md:border-r md:border-b-0 lg:w-80">
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-white/[0.08] px-4">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--rb-r-sm)] bg-white text-xs font-semibold text-zinc-950">
            R
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-sm font-medium tracking-tight text-zinc-100">
              Knowledge Base
            </h1>
            <p className="truncate text-[11px] text-zinc-500">
              pgvector • {activeProvider}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void onRefresh()}
          disabled={loadingDocs || clearingDocs}
          title="Refresh documents"
          className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--rb-r-sm)] border border-white/[0.08] bg-white/[0.03] text-zinc-400 transition hover:bg-white/[0.08] hover:text-zinc-100 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loadingDocs ? "animate-spin" : ""}`} />
        </button>
      </div>

      <div className="shrink-0 border-b border-white/[0.08] px-4 py-2 text-[11px]">
        {health ? (
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-zinc-400">
              <Database className="h-3 w-3 text-zinc-500" />
              {health.database === "connected" && health.pgvector_enabled
                ? `pgvector ${health.pgvector_version ?? "ready"}`
                : "Database unavailable"}
            </span>
            {health.status === "ok" ? (
              <span className="inline-flex items-center gap-1 text-emerald-400">
                <CheckCircle2 className="h-3 w-3" />
                Online
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-amber-400">
                <AlertCircle className="h-3 w-3" />
                Degraded
              </span>
            )}
          </div>
        ) : (
          <span className="text-zinc-500">Checking backend…</span>
        )}
        {health && !aiReady && (
          <p className="mt-2 rounded-[var(--rb-r-sm)] border border-amber-500/20 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
            Set <code className="font-mono">{missingKeyVar}</code> in{" "}
            <code className="font-mono">.env</code> to index and query.
          </p>
        )}
      </div>

      <div className="shrink-0 p-3">
        <div
          role="button"
          tabIndex={0}
          onClick={() => fileInputRef.current?.click()}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={(e) => void handleDrop(e)}
          className={`flex cursor-pointer items-center justify-between gap-3 rounded-[var(--rb-r-lg)] border border-dashed px-3.5 py-3 transition ${
            isDragging
              ? "border-white/40 bg-white/[0.06]"
              : "border-white/[0.12] bg-white/[0.02] hover:border-white/25 hover:bg-white/[0.04]"
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".pdf,.txt,.md"
            onChange={(e) => void handleFileChange(e)}
            className="hidden"
          />
          <div className="min-w-0 text-left">
            <p className="text-xs font-medium text-zinc-200">
              {uploadingFiles.length > 0 ? "Indexing files…" : "Add documents"}
            </p>
            <p className="text-[11px] text-zinc-500">Drop PDF, TXT, or Markdown</p>
          </div>
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--rb-r-sm)] border border-white/[0.08] bg-zinc-900 text-zinc-300">
            {uploadingFiles.length > 0 ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Plus className="h-3.5 w-3.5" />
            )}
          </div>
        </div>

        {uploadError && (
          <div className="mt-2.5 flex items-start justify-between gap-2 rounded-[var(--rb-r-md)] border border-rose-500/20 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
            <span className="break-words">{uploadError}</span>
            <button
              type="button"
              onClick={onDismissError}
              className="shrink-0 text-rose-300 hover:text-white"
              aria-label="Dismiss error"
            >
              ×
            </button>
          </div>
        )}
      </div>

      <div className="flex shrink-0 items-center justify-between px-4 pb-2">
        <div className="flex items-center gap-2 text-[11px] font-medium text-zinc-400">
          <span>Pinned sources</span>
          <span className="rounded-[var(--rb-r-xs)] bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
            {documents.length}
          </span>
        </div>

        {documents.length > 0 && (
          <button
            type="button"
            onClick={() => void onClearDocuments()}
            disabled={clearingDocs || uploadingFiles.length > 0}
            title="Clear all uploaded documents"
            className="inline-flex items-center gap-1 rounded-[var(--rb-r-xs)] px-1.5 py-0.5 text-[11px] text-zinc-400 transition hover:bg-white/[0.06] hover:text-rose-300 disabled:opacity-50"
          >
            {clearingDocs ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Trash2 className="h-3 w-3" />
            )}
            Clear
          </button>
        )}
      </div>

      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-3 pb-3">
        {uploadingFiles.map((name, idx) => (
          <div
            key={`uploading-${name}-${idx}`}
            className="rounded-[var(--rb-r-md)] border border-white/[0.08] bg-white/[0.03] px-3 py-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <FileTypeIcon filename={name} />
                <span className="truncate text-xs font-medium text-zinc-200">{name}</span>
              </div>
              <StatusBadge status="processing" />
            </div>
            <p className="mt-1 text-[11px] text-zinc-500">Extracting &amp; embedding…</p>
          </div>
        ))}

        {documents.length === 0 && uploadingFiles.length === 0 ? (
          <div className="rounded-[var(--rb-r-md)] border border-dashed border-white/[0.08] px-3 py-6 text-center">
            <p className="text-xs font-medium text-zinc-300">No sources yet</p>
            <p className="mt-1 text-[11px] text-zinc-500">
              Upload files above to index chunks.
            </p>
          </div>
        ) : (
          documents.map((doc) => {
            const isDeleting = deletingDocId === doc.id;
            return (
              <div
                key={doc.id}
                className="group rounded-[var(--rb-r-md)] border border-white/[0.06] bg-white/[0.02] px-3 py-2.5 transition hover:border-white/[0.12] hover:bg-white/[0.04]"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <FileTypeIcon filename={doc.filename} />
                    <span
                      title={doc.filename}
                      className="truncate text-xs font-medium text-zinc-200"
                    >
                      {doc.filename}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <StatusBadge status={doc.status} />
                    <button
                      type="button"
                      onClick={() => void onDeleteDocument(doc.id)}
                      disabled={isDeleting || clearingDocs}
                      title={`Remove ${doc.filename}`}
                      aria-label={`Remove ${doc.filename}`}
                      className="rounded-[var(--rb-r-xs)] p-1 text-zinc-500 transition hover:bg-white/[0.08] hover:text-rose-300 disabled:opacity-50"
                    >
                      {isDeleting ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Trash2 className="h-3 w-3" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="mt-1.5 flex items-center justify-between text-[11px] text-zinc-500">
                  <span>
                    {formatBytes(doc.file_size_bytes)} • {doc.chunk_count} chunk
                    {doc.chunk_count === 1 ? "" : "s"}
                  </span>
                  <span>{formatTimestamp(doc.uploaded_at)}</span>
                </div>

                {doc.status === "failed" && doc.error_message && (
                  <p className="mt-1 truncate text-[11px] text-rose-300" title={doc.error_message}>
                    {doc.error_message}
                  </p>
                )}
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
