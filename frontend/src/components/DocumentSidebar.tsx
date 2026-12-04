import { type CSSProperties, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ClipboardPaste,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Loader2,
  MessageSquare,
  PanelLeft,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";

import type { ChatSession, DocumentRecord, HealthStatus } from "../types/rag";

const DEFAULT_SIDEBAR_WIDTH = 320;
const MIN_SIDEBAR_WIDTH = 240;
const MAX_SIDEBAR_WIDTH = 520;

interface DocumentSidebarProps {
  documents: DocumentRecord[];
  chats: ChatSession[];
  activeChatId: string;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  desktopOpen: boolean;
  onToggleDesktop: () => void;
  sidebarWidth: number;
  onResizeWidth: (width: number) => void;
  isQuerying: boolean;
  uploadingFiles: string[];
  deletingDocId: string | null;
  clearingDocs: boolean;
  health: HealthStatus | null;
  uploadError: string | null;
  onDismissError: () => void;
  onUploadFiles: (files: FileList | File[]) => Promise<void>;
  onPasteFromClipboard: () => void;
  onWindowDragReset: () => void;
  onDeleteDocument: (documentId: string) => Promise<void>;
  onClearDocuments: () => Promise<void>;
  onNewChat: () => void;
  onSelectChat: (chatId: string) => void;
  onDeleteChat: (chatId: string) => void;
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
  if (lower.endsWith(".xlsx") || lower.endsWith(".csv") || lower.endsWith(".tsv")) {
    return <FileSpreadsheet className="h-3.5 w-3.5 shrink-0 text-zinc-500 dark:text-zinc-400" />;
  }
  if (/\.(?:md|markdown|html?|json|xml|ya?ml|rst|log)$/.test(lower)) {
    return <FileCode2 className="h-3.5 w-3.5 shrink-0 text-zinc-500 dark:text-zinc-400" />;
  }
  return <FileText className="h-3.5 w-3.5 shrink-0 text-zinc-500 dark:text-zinc-400" />;
}

function StatusBadge({ status }: { status: string }) {
  if (status === "indexed") {
    return null;
  }
  if (status === "pending" || status === "processing") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-[var(--rb-r-xs)] border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-amber-300">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-500 dark:bg-amber-400" />
        {status === "pending" ? "Queued" : "Reading"}
      </span>
    );
  }
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-[var(--rb-r-xs)] border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[10px] font-medium text-rose-700 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300">
      Failed
    </span>
  );
}

export function DocumentSidebar({
  documents,
  chats,
  activeChatId,
  mobileOpen,
  onCloseMobile,
  desktopOpen,
  onToggleDesktop,
  sidebarWidth,
  onResizeWidth,
  isQuerying,
  uploadingFiles,
  deletingDocId,
  clearingDocs,
  health,
  uploadError,
  onDismissError,
  onUploadFiles,
  onPasteFromClipboard,
  onWindowDragReset,
  onDeleteDocument,
  onClearDocuments,
  onNewChat,
  onSelectChat,
  onDeleteChat,
}: DocumentSidebarProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [isResizing, setIsResizing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const dragStartRef = useRef<{ startX: number; startWidth: number } | null>(null);

  useEffect(() => {
    if (!isResizing) return;

    const handlePointerMove = (event: PointerEvent) => {
      const origin = dragStartRef.current;
      if (!origin) return;
      const viewportLimit = Math.max(MIN_SIDEBAR_WIDTH, window.innerWidth - 360);
      const maxAllowed = Math.min(MAX_SIDEBAR_WIDTH, viewportLimit);
      const nextWidth = origin.startWidth + (event.clientX - origin.startX);
      onResizeWidth(Math.min(maxAllowed, Math.max(MIN_SIDEBAR_WIDTH, Math.round(nextWidth))));
    };

    const stopResizing = () => {
      dragStartRef.current = null;
      setIsResizing(false);
    };

    document.body.style.userSelect = "none";
    document.body.style.cursor = "col-resize";
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", stopResizing);
    window.addEventListener("pointercancel", stopResizing);
    return () => {
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", stopResizing);
      window.removeEventListener("pointercancel", stopResizing);
    };
  }, [isResizing, onResizeWidth]);

  const clampWidth = (width: number) => {
    const viewportLimit =
      typeof window !== "undefined" ? Math.max(MIN_SIDEBAR_WIDTH, window.innerWidth - 360) : MAX_SIDEBAR_WIDTH;
    const maxAllowed = Math.min(MAX_SIDEBAR_WIDTH, viewportLimit);
    return Math.min(maxAllowed, Math.max(MIN_SIDEBAR_WIDTH, Math.round(width)));
  };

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
    onWindowDragReset();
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
  const missingKeyVar = health?.llm_provider === "openai" ? "OPENAI_API_KEY" : "GEMINI_API_KEY";

  const visibleChats = chats.filter(
    (chat) => chat.messages.length > 0 || (chat.documentIds.length > 0 && chat.id !== activeChatId)
  );
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredDocuments = normalizedQuery
    ? documents.filter((doc) => doc.filename.toLowerCase().includes(normalizedQuery))
    : documents;
  const filteredChats = normalizedQuery
    ? visibleChats.filter(
        (chat) =>
          chat.title.toLowerCase().includes(normalizedQuery) ||
          chat.messages.some((msg) => msg.content.toLowerCase().includes(normalizedQuery))
      )
    : visibleChats;

  const handleToggleSearch = () => {
    setIsSearchOpen((prev) => {
      const next = !prev;
      if (next) {
        window.requestAnimationFrame(() => searchInputRef.current?.focus());
      } else {
        setSearchQuery("");
      }
      return next;
    });
  };

  const handleToggleSidebar = () => {
    if (window.matchMedia("(min-width: 768px)").matches) {
      onToggleDesktop();
    } else {
      onCloseMobile();
    }
  };

  return (
    <>
      <div
        aria-hidden="true"
        onClick={onCloseMobile}
        className={`fixed inset-0 z-30 bg-zinc-950/45 backdrop-blur-[1px] transition-opacity duration-200 md:hidden ${
          mobileOpen ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0"
        }`}
      />
      <aside
        style={{ "--sidebar-w": `${sidebarWidth}px` } as CSSProperties}
        className={`fixed inset-y-0 left-0 z-40 flex h-dvh w-[min(86vw,320px)] max-w-full shrink-0 flex-col border-r border-zinc-200 bg-zinc-50 pb-[env(safe-area-inset-bottom)] shadow-xl md:relative md:inset-auto md:z-auto md:h-full md:w-[var(--sidebar-w)] md:translate-x-0 md:pb-0 md:shadow-none dark:border-white/[0.08] dark:bg-[#0a0a0c] ${
          isResizing ? "transition-none" : "transition-transform duration-200 ease-out"
        } ${
          mobileOpen
            ? "pointer-events-auto translate-x-0"
            : "pointer-events-none -translate-x-full md:pointer-events-auto"
        } ${desktopOpen ? "" : "md:hidden"}`}
      >
        <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-zinc-200 px-3.5 sm:px-4 dark:border-white/[0.08]">
          <div className="min-w-0">
            <h1 className="truncate text-sm font-medium tracking-tight text-zinc-950 dark:text-zinc-100">
              Knowledge Base
            </h1>
            <p className="truncate text-[11px] text-zinc-500">
              <span className="md:hidden">Assistant</span>
              <span className="hidden md:inline">Document assistant</span>
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              onClick={handleToggleSearch}
              title="Search chats and sources"
              aria-label="Search chats and sources"
              aria-expanded={isSearchOpen}
              className={`inline-flex h-8 w-8 items-center justify-center rounded-[var(--rb-r-sm)] transition ${
                isSearchOpen
                  ? "bg-zinc-200/80 text-zinc-950 dark:bg-white/[0.10] dark:text-white"
                  : "text-zinc-500 hover:bg-zinc-200/70 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-white/[0.08] dark:hover:text-zinc-100"
              }`}
            >
              <Search className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleToggleSidebar}
              title="Collapse sidebar"
              aria-label="Collapse sidebar"
              className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--rb-r-sm)] text-zinc-500 transition hover:bg-zinc-200/70 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-white/[0.08] dark:hover:text-zinc-100"
            >
              <PanelLeft className="h-4 w-4" />
            </button>
          </div>
        </div>

        {isSearchOpen && (
          <div className="shrink-0 border-b border-zinc-200 px-3 py-2 dark:border-white/[0.08]">
            <div className="flex items-center gap-2 rounded-[var(--rb-r-md)] border border-zinc-200 bg-white px-2.5 py-1.5 focus-within:border-zinc-400 dark:border-white/[0.10] dark:bg-white/[0.03] dark:focus-within:border-white/25">
              <Search className="h-3.5 w-3.5 shrink-0 text-zinc-400 dark:text-zinc-500" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    if (searchQuery) {
                      setSearchQuery("");
                    } else {
                      setIsSearchOpen(false);
                    }
                  }
                }}
                placeholder="Search chats & sources…"
                aria-label="Search chats and sources"
                className="min-w-0 flex-1 bg-transparent text-base text-zinc-950 placeholder:text-zinc-400 focus:outline-none sm:text-xs dark:text-zinc-100 dark:placeholder:text-zinc-500"
              />
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setIsSearchOpen(false);
                }}
                aria-label="Close search"
                className="rounded-[var(--rb-r-xs)] p-0.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:text-zinc-500 dark:hover:bg-white/[0.08] dark:hover:text-zinc-200"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          </div>
        )}

        {(!health || health.status !== "ok" || health.database !== "connected" || !aiReady) && (
          <div className="shrink-0 space-y-2 border-b border-zinc-200 px-4 py-2 text-[11px] dark:border-white/[0.08]">
            {!health ? (
              <span className="block text-zinc-500">Connecting…</span>
            ) : (
              <>
                {(health.status !== "ok" || health.database !== "connected") && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-zinc-600 dark:text-zinc-400">
                      <AlertCircle className="h-3 w-3 text-amber-600 dark:text-amber-400" />
                      {health.database === "connected" ? "Assistant limited" : "Service unavailable"}
                    </span>
                    <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400">
                      Limited
                    </span>
                  </div>
                )}
                {!aiReady && (
                  <p className="rounded-[var(--rb-r-sm)] border border-amber-300/70 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-200">
                    Assistant key not configured (<code className="font-mono">{missingKeyVar}</code>).
                  </p>
                )}
              </>
            )}
          </div>
        )}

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
              ? "border-zinc-900 bg-zinc-100 dark:border-white/40 dark:bg-white/[0.06]"
              : "border-zinc-300 bg-white hover:border-zinc-400 hover:bg-zinc-100/70 dark:border-white/[0.12] dark:bg-white/[0.02] dark:hover:border-white/25 dark:hover:bg-white/[0.04]"
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".pdf,.docx,.pptx,.xlsx,.csv,.tsv,.txt,.md,.markdown,.rst,.html,.htm,.json,.xml,.yaml,.yml,.log"
            onChange={(e) => void handleFileChange(e)}
            className="hidden"
          />
          <div className="min-w-0 text-left">
            <p className="text-xs font-medium text-zinc-900 dark:text-zinc-200">
              {uploadingFiles.length > 0 ? "Uploading files…" : "Add documents"}
            </p>
            <p className="text-[11px] text-zinc-500">Drop PDF, DOCX, PPTX, XLSX, CSV, TXT, MD</p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onPasteFromClipboard();
              }}
              title="Paste copied file or text (Cmd/Ctrl+V)"
              aria-label="Paste copied file or text"
              className="flex h-7 w-7 items-center justify-center rounded-[var(--rb-r-sm)] border border-zinc-200 bg-zinc-50 text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-950 dark:border-white/[0.08] dark:bg-zinc-900 dark:text-zinc-400 dark:hover:bg-white/[0.08] dark:hover:text-zinc-100"
            >
              <ClipboardPaste className="h-3.5 w-3.5" />
            </button>
            <div className="flex h-7 w-7 items-center justify-center rounded-[var(--rb-r-sm)] border border-zinc-200 bg-zinc-50 text-zinc-700 dark:border-white/[0.08] dark:bg-zinc-900 dark:text-zinc-300">
              {uploadingFiles.length > 0 ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Plus className="h-3.5 w-3.5" />
              )}
            </div>
          </div>
        </div>

        {uploadError && (
          <div className="mt-2.5 flex items-start justify-between gap-2 rounded-[var(--rb-r-md)] border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-200">
            <span className="break-words">{uploadError}</span>
            <button
              type="button"
              onClick={onDismissError}
              className="shrink-0 text-rose-500 hover:text-rose-800 dark:text-rose-300 dark:hover:text-white"
              aria-label="Dismiss error"
            >
              ×
            </button>
          </div>
        )}
      </div>

      <div className="flex shrink-0 items-center justify-between px-4 pb-2">
        <div className="flex items-center gap-2 text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
          <span>Pinned sources</span>
          <span className="rounded-[var(--rb-r-xs)] bg-zinc-200/80 px-1.5 py-0.5 font-mono text-[10px] text-zinc-800 dark:bg-white/[0.06] dark:text-zinc-300">
            {documents.length}
          </span>
        </div>

        {documents.length > 0 && (
          <button
            type="button"
            onClick={() => void onClearDocuments()}
            disabled={clearingDocs || uploadingFiles.length > 0}
            title="Clear documents for this chat"
            className="inline-flex items-center gap-1 rounded-[var(--rb-r-xs)] px-1.5 py-0.5 text-[11px] text-zinc-500 transition hover:bg-zinc-200/70 hover:text-rose-600 disabled:opacity-50 dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-rose-300"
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

      <div className="min-h-[104px] flex-1 space-y-1.5 overflow-y-auto px-3 pb-3">
        {uploadingFiles.map((name, idx) => (
          <div
            key={`uploading-${name}-${idx}`}
            className="rounded-[var(--rb-r-md)] border border-zinc-200 bg-white px-3 py-2.5 dark:border-white/[0.08] dark:bg-white/[0.03]"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <FileTypeIcon filename={name} />
                <span className="truncate text-xs font-medium text-zinc-900 dark:text-zinc-200">{name}</span>
              </div>
              <StatusBadge status="processing" />
            </div>
            <p className="mt-1 text-[11px] text-zinc-500">Reading document…</p>
          </div>
        ))}

        {documents.length === 0 && uploadingFiles.length === 0 ? (
          <div className="rounded-[var(--rb-r-md)] border border-dashed border-zinc-200 bg-white/60 px-3 py-5 text-center dark:border-white/[0.08] dark:bg-transparent">
            <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">No sources in this chat</p>
            <p className="mt-1 text-[11px] text-zinc-500">
              Upload PDF, Word, PowerPoint, Excel, CSV, TXT, or Markdown files above.
            </p>
          </div>
        ) : filteredDocuments.length === 0 && uploadingFiles.length === 0 ? (
          <div className="rounded-[var(--rb-r-md)] border border-dashed border-zinc-200 bg-white/60 px-3 py-4 text-center dark:border-white/[0.08] dark:bg-transparent">
            <p className="text-xs text-zinc-500">No matching sources</p>
          </div>
        ) : (
          filteredDocuments.map((doc) => {
            const isDeleting = deletingDocId === doc.id;
            return (
              <div
                key={doc.id}
                className="group rounded-[var(--rb-r-md)] border border-zinc-200 bg-white px-3 py-2.5 transition hover:border-zinc-300 hover:bg-zinc-50/70 dark:border-white/[0.06] dark:bg-white/[0.02] dark:hover:border-white/[0.12] dark:hover:bg-white/[0.04]"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <FileTypeIcon filename={doc.filename} />
                    <span
                      title={doc.filename}
                      className="truncate text-xs font-medium text-zinc-900 dark:text-zinc-200"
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
                      className="rounded-[var(--rb-r-xs)] p-1 text-zinc-400 transition hover:bg-zinc-100 hover:text-rose-600 disabled:opacity-50 dark:text-zinc-500 dark:hover:bg-white/[0.08] dark:hover:text-rose-300"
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
                    {formatBytes(doc.file_size_bytes)} • {doc.chunk_count} section
                    {doc.chunk_count === 1 ? "" : "s"}
                  </span>
                  <span>{formatTimestamp(doc.uploaded_at)}</span>
                </div>

                {doc.status === "failed" && doc.error_message && (
                  <p className="mt-1 truncate text-[11px] text-rose-600 dark:text-rose-300" title={doc.error_message}>
                    {doc.error_message}
                  </p>
                )}
              </div>
            );
          })
        )}
      </div>

      {visibleChats.length > 0 && (
        <div className="shrink-0 border-t border-zinc-200 px-3 py-2.5 dark:border-white/[0.08]">
          <div className="mb-1.5 flex items-center justify-between px-1">
            <div className="flex items-center gap-2 text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
              <span>Chat history</span>
              <span className="rounded-[var(--rb-r-xs)] bg-zinc-200/80 px-1.5 py-0.5 font-mono text-[10px] text-zinc-800 dark:bg-white/[0.06] dark:text-zinc-300">
                {visibleChats.length}
              </span>
            </div>
            <button
              type="button"
              onClick={onNewChat}
              disabled={isQuerying}
              className="text-[11px] font-medium text-zinc-600 transition hover:text-zinc-950 disabled:opacity-50 dark:text-zinc-400 dark:hover:text-zinc-100"
            >
              New chat
            </button>
          </div>
          <div className="max-h-[min(44vh,376px)] space-y-1 overflow-y-auto pr-0.5 md:max-h-[376px]">
            {filteredChats.length === 0 ? (
              <p className="px-2 py-2 text-center text-xs text-zinc-500">No matching chats</p>
            ) : (
              filteredChats.map((chat) => {
                const isActive = chat.id === activeChatId;
                return (
                  <div
                    key={chat.id}
                    className={`group flex items-center justify-between gap-1.5 rounded-[var(--rb-r-md)] border px-2.5 py-1.5 transition ${
                      isActive
                        ? "border-zinc-300 bg-white text-zinc-950 dark:border-white/[0.14] dark:bg-white/[0.07] dark:text-white"
                        : "border-transparent text-zinc-600 hover:border-zinc-200 hover:bg-white/80 hover:text-zinc-950 dark:text-zinc-400 dark:hover:border-white/[0.06] dark:hover:bg-white/[0.03] dark:hover:text-zinc-200"
                    }`}
                  >
                    <button
                      type="button"
                      disabled={isQuerying}
                      onClick={() => onSelectChat(chat.id)}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left disabled:opacity-60"
                    >
                      <MessageSquare className="h-3 w-3 shrink-0 text-zinc-400 dark:text-zinc-500" />
                      <span className="truncate text-xs font-medium">{chat.title}</span>
                    </button>
                    <button
                      type="button"
                      disabled={isQuerying}
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteChat(chat.id);
                      }}
                      title={`Delete chat: ${chat.title}`}
                      aria-label={`Delete chat: ${chat.title}`}
                      className="pointer-events-none shrink-0 rounded-[var(--rb-r-xs)] p-1 text-zinc-400 opacity-0 transition group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 focus:pointer-events-auto focus:opacity-100 hover:bg-zinc-200/70 hover:text-rose-600 disabled:pointer-events-none disabled:opacity-0 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-70 [@media(hover:none)]:disabled:opacity-0 dark:text-zinc-500 dark:hover:bg-white/[0.08] dark:hover:text-rose-300"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize sidebar"
          aria-valuemin={MIN_SIDEBAR_WIDTH}
          aria-valuemax={MAX_SIDEBAR_WIDTH}
          aria-valuenow={sidebarWidth}
          tabIndex={0}
          title="Drag to resize sidebar (double-click to reset)"
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            dragStartRef.current = { startX: e.clientX, startWidth: sidebarWidth };
            setIsResizing(true);
          }}
          onDoubleClick={() => onResizeWidth(DEFAULT_SIDEBAR_WIDTH)}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight") {
              e.preventDefault();
              onResizeWidth(clampWidth(sidebarWidth + 16));
            } else if (e.key === "ArrowLeft") {
              e.preventDefault();
              onResizeWidth(clampWidth(sidebarWidth - 16));
            }
          }}
          className={`hidden md:block absolute -right-1 inset-y-0 z-20 w-2 cursor-col-resize select-none transition-colors ${
            isResizing
              ? "bg-zinc-400/50 dark:bg-white/25"
              : "hover:bg-zinc-300/60 dark:hover:bg-white/15"
          }`}
        />
      </aside>
    </>
  );
}
