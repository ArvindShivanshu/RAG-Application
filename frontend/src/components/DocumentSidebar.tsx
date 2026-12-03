import { useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Database,
  FileCode2,
  FileText,
  Loader2,
  RefreshCw,
  Trash2,
  UploadCloud,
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
    return <FileCode2 className="h-4 w-4 shrink-0 text-indigo-400" />;
  }
  if (lower.endsWith(".pdf")) {
    return <FileText className="h-4 w-4 shrink-0 text-rose-400" />;
  }
  return <FileText className="h-4 w-4 shrink-0 text-sky-400" />;
}

function StatusIndicator({ status }: { status: string }) {
  if (status === "indexed") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-emerald-400/20 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
        Indexed
      </span>
    );
  }
  if (status === "pending" || status === "processing") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-amber-400/20 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-300">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-400" />
        {status === "pending" ? "Pending" : "Indexing"}
      </span>
    );
  }
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-rose-400/20 bg-rose-500/10 px-2 py-0.5 text-[11px] font-medium text-rose-300">
      <span className="h-1.5 w-1.5 rounded-full bg-rose-400" />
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
    <aside className="flex max-h-[45vh] w-full shrink-0 flex-col border-b border-white/10 bg-[#0d121f] md:h-full md:max-h-none md:w-80 md:border-r md:border-b-0 lg:w-96">
      <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-5 py-4">
        <div>
          <h1 className="text-base font-semibold tracking-tight text-white">RAG Knowledge Base</h1>
          <p className="mt-0.5 text-xs text-slate-400">PostgreSQL + pgvector • {activeProvider}</p>
        </div>
        <button
          type="button"
          onClick={() => void onRefresh()}
          disabled={loadingDocs || clearingDocs}
          title="Refresh documents"
          className="rounded-lg border border-white/10 bg-white/5 p-2 text-slate-300 transition hover:bg-white/10 hover:text-white disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${loadingDocs ? "animate-spin" : ""}`} />
        </button>
      </div>

      <div className="shrink-0 border-b border-white/10 px-5 py-2.5 text-xs">
        {health ? (
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-slate-300">
              <Database className="h-3.5 w-3.5 text-sky-400" />
              {health.database === "connected" && health.pgvector_enabled
                ? `pgvector ${health.pgvector_version ?? "ready"}`
                : "Database unavailable"}
            </span>
            {health.status === "ok" ? (
              <span className="inline-flex items-center gap-1 font-medium text-emerald-400">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Online
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 font-medium text-amber-400">
                <AlertCircle className="h-3.5 w-3.5" />
                Degraded
              </span>
            )}
          </div>
        ) : (
          <span className="text-slate-500">Checking backend connection…</span>
        )}
        {health && !aiReady && (
          <p className="mt-2 rounded-lg border border-amber-400/20 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
            Set <code className="font-mono font-semibold">{missingKeyVar}</code> in{" "}
            <code className="font-mono">.env</code> to embed and query documents.
          </p>
        )}
      </div>

      <div className="shrink-0 p-4">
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
          className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-4 py-5 text-center transition ${
            isDragging
              ? "border-sky-400 bg-sky-500/10"
              : "border-white/15 bg-slate-900/50 hover:border-sky-400/45 hover:bg-slate-900/80"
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
          <div className="mb-2.5 rounded-full border border-white/10 bg-white/5 p-2.5 text-sky-400">
            {uploadingFiles.length > 0 ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <UploadCloud className="h-5 w-5" />
            )}
          </div>
          <p className="text-sm font-medium text-slate-100">
            {uploadingFiles.length > 0 ? "Uploading & indexing…" : "Drop files or click to upload"}
          </p>
          <p className="mt-1 text-xs text-slate-400">PDF, TXT, and Markdown (.md)</p>
        </div>

        {uploadError && (
          <div className="mt-3 flex items-start justify-between gap-2 rounded-xl border border-rose-400/25 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
            <span className="break-words">{uploadError}</span>
            <button
              type="button"
              onClick={onDismissError}
              className="shrink-0 font-semibold text-rose-300 hover:text-white"
              aria-label="Dismiss error"
            >
              ×
            </button>
          </div>
        )}
      </div>

      <div className="flex shrink-0 items-center justify-between px-5 pb-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
        <div className="flex items-center gap-2">
          <span>Documents</span>
          <span className="rounded-full bg-white/5 px-2 py-0.5 text-slate-300">
            {documents.length}
          </span>
        </div>

        {documents.length > 0 && (
          <button
            type="button"
            onClick={() => void onClearDocuments()}
            disabled={clearingDocs || uploadingFiles.length > 0}
            title="Clear all uploaded documents"
            className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[11px] font-medium normal-case tracking-normal text-slate-300 transition hover:border-rose-400/35 hover:bg-rose-500/10 hover:text-rose-200 disabled:opacity-50"
          >
            {clearingDocs ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Trash2 className="h-3 w-3" />
            )}
            Clear uploaded
          </button>
        )}
      </div>

      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-4 pb-4">
        {uploadingFiles.map((name, idx) => (
          <div
            key={`uploading-${name}-${idx}`}
            className="rounded-xl border border-amber-400/25 bg-amber-500/10 p-3"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <FileTypeIcon filename={name} />
                <span className="truncate text-sm font-medium text-slate-100">{name}</span>
              </div>
              <StatusIndicator status="processing" />
            </div>
            <p className="mt-1.5 text-[11px] text-amber-200">
              Extracting text and generating embeddings…
            </p>
          </div>
        ))}

        {documents.length === 0 && uploadingFiles.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/10 bg-white/[0.02] px-4 py-8 text-center">
            <p className="text-xs font-medium text-slate-300">No documents uploaded yet</p>
            <p className="mt-1 text-[11px] text-slate-500">
              Drop a PDF, TXT, or MD file above to index it.
            </p>
          </div>
        ) : (
          documents.map((doc) => {
            const isDeleting = deletingDocId === doc.id;
            return (
              <div
                key={doc.id}
                className="group rounded-xl border border-white/10 bg-slate-900/50 p-3 transition hover:border-white/20 hover:bg-slate-900/80"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <FileTypeIcon filename={doc.filename} />
                    <span
                      title={doc.filename}
                      className="truncate text-sm font-medium text-slate-100"
                    >
                      {doc.filename}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <StatusIndicator status={doc.status} />
                    <button
                      type="button"
                      onClick={() => void onDeleteDocument(doc.id)}
                      disabled={isDeleting || clearingDocs}
                      title={`Remove ${doc.filename}`}
                      aria-label={`Remove ${doc.filename}`}
                      className="rounded-md p-1 text-slate-500 transition hover:bg-white/10 hover:text-rose-300 disabled:opacity-50"
                    >
                      {isDeleting ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
                  <span>
                    {formatBytes(doc.file_size_bytes)} • {doc.chunk_count} chunk
                    {doc.chunk_count === 1 ? "" : "s"}
                  </span>
                  <span>{formatTimestamp(doc.uploaded_at)}</span>
                </div>

                {doc.status === "failed" && doc.error_message && (
                  <p className="mt-1.5 truncate text-[11px] text-rose-300" title={doc.error_message}>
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
