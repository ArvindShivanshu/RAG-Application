import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  createSharedChat,
  deleteDocument,
  extractErrorMessage,
  fetchChatTitle,
  fetchDocuments,
  fetchHealth,
  fetchPersonalizedBot,
  fetchSharedChat,
  type PersonalizedBotResponse,
  streamRag,
  uploadDocument,
} from "./api/client";
import { ChatPanel } from "./components/ChatPanel";
import { CreateBotPage } from "./components/CreateBotPage";
import { DocumentSidebar } from "./components/DocumentSidebar";
import type { UploadProgressState } from "./components/UploadDropPill";
import type {
  ChatMessage,
  ChatSession,
  DocumentRecord,
  HealthStatus,
  ImageAttachment,
  RagQueryResponse,
  RetrievedChunk,
  UiChatEntry,
} from "./types/rag";

const ALLOWED_EXTENSIONS = [
  ".pdf",
  ".docx",
  ".pptx",
  ".xlsx",
  ".csv",
  ".tsv",
  ".txt",
  ".md",
  ".markdown",
  ".rst",
  ".html",
  ".htm",
  ".json",
  ".xml",
  ".yaml",
  ".yml",
  ".log",
];
const CHATS_STORAGE_KEY = "rag_studio_chats_v1";
const ACTIVE_CHAT_STORAGE_KEY = "rag_studio_active_chat_v1";
const SIDEBAR_WIDTH_STORAGE_KEY = "rag_studio_sidebar_width_v1";
const DEFAULT_SIDEBAR_WIDTH = 320;
const MIN_SIDEBAR_WIDTH = 240;
const MAX_SIDEBAR_WIDTH = 520;

function loadStoredSidebarWidth(): number {
  try {
    const raw = window.localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY);
    if (!raw) return DEFAULT_SIDEBAR_WIDTH;
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) {
      return Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, Math.round(parsed)));
    }
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_SIDEBAR_WIDTH;
}

function hasSupportedExtension(filename: string): boolean {
  const lower = filename.toLowerCase();
  return ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

function buildPastedTextFile(rawText: string): File {
  const firstWords = rawText
    .trim()
    .split(/\s+/)
    .slice(0, 4)
    .join("-")
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  const stamp = new Date().toISOString().slice(11, 19).replace(/:/g, "");
  const name = firstWords ? `pasted-${firstWords}.txt` : `pasted-note-${stamp}.txt`;
  return new File([rawText], name, { type: "text/plain" });
}

function extractTransferFiles(dataTransfer: DataTransfer | null): File[] {
  if (!dataTransfer) return [];
  if (dataTransfer.files && dataTransfer.files.length > 0) {
    return Array.from(dataTransfer.files);
  }
  const files: File[] = [];
  for (const item of Array.from(dataTransfer.items ?? [])) {
    if (item.kind === "file") {
      const file = item.getAsFile();
      if (file) files.push(file);
    }
  }
  return files;
}

function hasTransferFiles(dataTransfer: DataTransfer | null): boolean {
  return Boolean(dataTransfer && Array.from(dataTransfer.types ?? []).includes("Files"));
}

function createEmptyChat(): ChatSession {
  const now = new Date().toISOString();
  return {
    id: `chat-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: "New chat",
    titleGenerated: false,
    messages: [],
    documentIds: [],
    createdAt: now,
    updatedAt: now,
  };
}

function humanizeFilename(filename: string): string {
  const stem = filename.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
  if (!stem) return "Document chat";
  const words = stem.split(/\s+/).slice(0, 6);
  const title = words
    .map((word) => (word === word.toUpperCase() ? word : word.charAt(0).toUpperCase() + word.slice(1)))
    .join(" ");
  return title.length > 44 ? `${title.slice(0, 44).trimEnd()}…` : title;
}

function deriveProvisionalTitle(
  filenames: string[],
  currentTitle: string
): string {
  if (filenames.length > 0) {
    return humanizeFilename(filenames[0]);
  }
  return currentTitle === "New chat" ? "Document conversation" : currentTitle;
}

function sanitizeMessagesForStorage(messages: UiChatEntry[]): UiChatEntry[] {
  return messages
    .filter((msg) => !msg.isStreaming && msg.content.trim().length > 0)
    .map(({ id, role, content, sources, chunks, isError }) => ({
      id,
      role,
      content,
      ...(sources ? { sources } : {}),
      ...(chunks ? { chunks } : {}),
      ...(isError ? { isError } : {}),
    }));
}

function loadStoredChatState(): {
  hadStoredKey: boolean;
  chats: ChatSession[];
  activeChatId: string;
} {
  try {
    const rawChats = window.localStorage.getItem(CHATS_STORAGE_KEY);
    if (rawChats !== null) {
      const parsed = JSON.parse(rawChats) as unknown;
      if (Array.isArray(parsed) && parsed.length > 0) {
        const validChats: ChatSession[] = parsed
          .filter((item): item is ChatSession => Boolean(item && typeof item === "object" && typeof (item as ChatSession).id === "string"))
          .map((item) => ({
            id: item.id,
            title: typeof item.title === "string" && item.title.trim() ? item.title : "New chat",
            titleGenerated: Boolean(item.titleGenerated),
            messages: Array.isArray(item.messages) ? item.messages : [],
            documentIds: Array.isArray(item.documentIds) ? item.documentIds : [],
            ...(typeof item.botId === "string" && item.botId ? { botId: item.botId } : {}),
            ...(Array.isArray(item.botDocNames) ? { botDocNames: item.botDocNames } : {}),
            ...(typeof item.botCreatedByMe === "boolean"
              ? { botCreatedByMe: item.botCreatedByMe }
              : {}),
            createdAt: typeof item.createdAt === "string" ? item.createdAt : new Date().toISOString(),
            updatedAt: typeof item.updatedAt === "string" ? item.updatedAt : new Date().toISOString(),
          }));
        if (validChats.length > 0) {
          const urlChatId = new URLSearchParams(window.location.search).get("chat")?.trim();
          const urlChatExists = urlChatId && validChats.some((c) => c.id === urlChatId);
          if (urlChatExists) {
            return {
              hadStoredKey: true,
              chats: validChats,
              activeChatId: urlChatId,
            };
          }
          const existingEmpty = validChats.find(
            (c) => c.messages.length === 0 && c.documentIds.length === 0 && !c.botId
          );
          if (existingEmpty) {
            return {
              hadStoredKey: true,
              chats: validChats,
              activeChatId: existingEmpty.id,
            };
          }
          const fresh = createEmptyChat();
          return {
            hadStoredKey: true,
            chats: [fresh, ...validChats],
            activeChatId: fresh.id,
          };
        }
      }
      const fresh = createEmptyChat();
      return { hadStoredKey: true, chats: [fresh], activeChatId: fresh.id };
    }
  } catch {
    // Ignore corrupt localStorage payloads and fall back cleanly
  }

  const initial = createEmptyChat();
  return { hadStoredKey: false, chats: [initial], activeChatId: initial.id };
}

export function App() {
  const initialStateRef = useRef<ReturnType<typeof loadStoredChatState> | null>(null);
  if (initialStateRef.current === null) {
    initialStateRef.current = loadStoredChatState();
  }

  const THEME_STORAGE_KEY = "rag_theme_v1";

  function loadStoredTheme(): "light" | "dark" {
    try {
      const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (raw === "light" || raw === "dark") return raw;
    } catch {
      // Ignore storage errors
    }
    return "dark";
  }

  const [theme, setTheme] = useState<"light" | "dark">(() => loadStoredTheme());
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isDesktopSidebarOpen, setIsDesktopSidebarOpen] = useState(true);
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => loadStoredSidebarWidth());
  const [chats, setChats] = useState<ChatSession[]>(initialStateRef.current.chats);
  const [activeChatId, setActiveChatId] = useState<string>(initialStateRef.current.activeChatId);
  const [allDocuments, setAllDocuments] = useState<DocumentRecord[]>([]);
  const [uploadingFiles, setUploadingFiles] = useState<string[]>([]);
  const [uploadProgress, setUploadProgress] = useState<UploadProgressState | null>(null);
  const [deletingDocId, setDeletingDocId] = useState<string | null>(null);
  const [clearingDocs, setClearingDocs] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDraggingWindowFile, setIsDraggingWindowFile] = useState(false);
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [isQuerying, setIsQuerying] = useState(false);
  const [isCreateBotPage, setIsCreateBotPage] = useState(
    () =>
      window.location.pathname === "/create-chatbot" ||
      new URLSearchParams(window.location.search).get("page") === "create-chatbot"
  );
  const [sharedChat, setSharedChat] = useState<{
    title: string;
    messages: UiChatEntry[];
  } | null>(null);
  const [shareError, setShareError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const dragCounterRef = useRef(0);
  const uploadDoneTimerRef = useRef<number | null>(null);
  const uploadFilesRef = useRef<(files: FileList | File[]) => Promise<void>>(async () => { });
  const chatsRef = useRef<ChatSession[]>(chats);
  chatsRef.current = chats;
  const isBotSessionRef = useRef(false);
  const botInitPendingRef = useRef(
    Boolean(new URLSearchParams(window.location.search).get("bot")?.trim())
  );
  const titleRequestsRef = useRef<Set<string>>(new Set());

  const requestGeneratedChatTitle = useCallback(
    async (chatId: string, question: string, answer: string, filenames: string[]) => {
      if (!question.trim() || titleRequestsRef.current.has(chatId)) return;
      titleRequestsRef.current.add(chatId);
      try {
        const title = await fetchChatTitle(question, answer, filenames);
        if (title && title.trim()) {
          setChats((prev) =>
            prev.map((chat) =>
              chat.id === chatId ? { ...chat, title: title.trim(), titleGenerated: true } : chat
            )
          );
        }
      } catch {
        // Keep provisional title cleanly if title generation request fails
      }
    },
    []
  );

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(sidebarWidth));
    } catch {
      // Ignore storage errors
    }
  }, [sidebarWidth]);

  useEffect(() => {
    if (!isMobileSidebarOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsMobileSidebarOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isMobileSidebarOpen]);

  useEffect(() => {
    try {
      const serializable = chats.map((chat) => ({
        ...chat,
        messages: sanitizeMessagesForStorage(chat.messages),
      }));
      window.localStorage.setItem(CHATS_STORAGE_KEY, JSON.stringify(serializable));
      window.localStorage.setItem(ACTIVE_CHAT_STORAGE_KEY, activeChatId);
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }, [chats, activeChatId]);

  const activeChat = useMemo(
    () => chats.find((chat) => chat.id === activeChatId) ?? chats[0],
    [chats, activeChatId]
  );
  const isBotSession = Boolean(activeChat.botId);
  isBotSessionRef.current = isBotSession;

  const activeDocuments = useMemo(() => {
    const idSet = new Set(activeChat.documentIds);
    return allDocuments.filter((doc) => idSet.has(doc.id));
  }, [allDocuments, activeChat.documentIds]);

  const loadDocuments = useCallback(async () => {
    try {
      const knownIds = Array.from(
        new Set(chatsRef.current.flatMap((chat) => chat.documentIds).filter(Boolean))
      );
      const response = await fetchDocuments(knownIds);
      setAllDocuments(response.documents);
    } catch (error) {
      setUploadError(extractErrorMessage(error));
    }
  }, []);

  const loadHealth = useCallback(async () => {
    try {
      const status = await fetchHealth();
      setHealth(status);
    } catch {
      setHealth(null);
    }
  }, []);

  useEffect(() => {
    const shareId = new URLSearchParams(window.location.search).get("share")?.trim();
    if (!shareId) return;
    void (async () => {
      try {
        const data = await fetchSharedChat(shareId);
        setSharedChat({
          title: data.title,
          messages: data.messages.map((m) => ({
            id: m.id,
            role: m.role,
            content: m.content,
            images: m.images,
            sources: m.sources,
            chunks: m.chunks,
          })),
        });
      } catch (err) {
        setShareError(extractErrorMessage(err));
      }
    })();
  }, []);

  const registerPersonalizedBotChat = useCallback(
    (bot: PersonalizedBotResponse, activate: boolean) => {
      const existing = chatsRef.current.find((chat) => chat.botId === bot.bot_id);
      if (existing) {
        if (activate) setActiveChatId(existing.id);
        return;
      }
      const now = new Date().toISOString();
      const newChat: ChatSession = {
        id: `bot-${bot.bot_id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: bot.title,
        titleGenerated: true,
        messages: [],
        documentIds: bot.document_ids,
        botId: bot.bot_id,
        botDocNames: bot.doc_names,
        botCreatedByMe: true,
        createdAt: now,
        updatedAt: now,
      };
      setChats((prev) => [newChat, ...prev]);
      if (activate) {
        setActiveChatId(newChat.id);
      }
    },
    []
  );

  const openPersonalizedBotChat = useCallback((bot: PersonalizedBotResponse) => {
    const existingEmpty = chatsRef.current.find(
      (chat) => chat.botId === bot.bot_id && chat.messages.length === 0
    );
    if (existingEmpty) {
      setActiveChatId(existingEmpty.id);
      return;
    }
    const now = new Date().toISOString();
    const newChat: ChatSession = {
      id: `bot-${bot.bot_id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: bot.title,
      titleGenerated: true,
      messages: [],
      documentIds: bot.document_ids,
      botId: bot.bot_id,
      botDocNames: bot.doc_names,
      botCreatedByMe: false,
      createdAt: now,
      updatedAt: now,
    };
    setChats((prev) => {
      const alreadyEmpty = prev.find(
        (chat) => chat.botId === bot.bot_id && chat.messages.length === 0
      );
      if (alreadyEmpty) return prev;
      return [newChat, ...prev];
    });
    setActiveChatId(newChat.id);
  }, []);

  const handledBotIdRef = useRef<string | null>(null);

  useEffect(() => {
    const url = new URL(window.location.href);
    const botId = url.searchParams.get("bot")?.trim();
    if (!botId) {
      botInitPendingRef.current = false;
      return;
    }
    if (handledBotIdRef.current === botId) {
      return;
    }
    handledBotIdRef.current = botId;
    void (async () => {
      try {
        const bot = await fetchPersonalizedBot(botId);
        openPersonalizedBotChat(bot);
      } catch (err) {
        setUploadError(extractErrorMessage(err));
      } finally {
        botInitPendingRef.current = false;
      }
    })();
  }, [openPersonalizedBotChat]);

  useEffect(() => {
    const onPopState = () => {
      setIsCreateBotPage(
        window.location.pathname === "/create-chatbot" ||
          new URLSearchParams(window.location.search).get("page") === "create-chatbot"
      );
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    if (isCreateBotPage || sharedChat || shareError || botInitPendingRef.current) return;
    if (new URLSearchParams(window.location.search).get("share")) return;

    const nextUrl =
      activeChat.messages.length > 0 || activeChat.documentIds.length > 0 || activeChat.botId
        ? `/?chat=${encodeURIComponent(activeChat.id)}`
        : "/";

    const current = window.location.pathname + window.location.search;
    if (current !== nextUrl) {
      window.history.replaceState({}, "", nextUrl);
    }
  }, [
    isCreateBotPage,
    activeChat.id,
    activeChat.botId,
    activeChat.messages.length,
    activeChat.documentIds.length,
    sharedChat,
    shareError,
  ]);

  useEffect(() => {
    void loadDocuments();
    void loadHealth();
  }, [loadDocuments, loadHealth]);

  useEffect(() => {
    const hasInFlight = allDocuments.some(
      (doc) => doc.status === "pending" || doc.status === "processing"
    );
    if (!hasInFlight) return undefined;

    const timer = window.setInterval(() => {
      void loadDocuments();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [allDocuments, loadDocuments]);

  useEffect(() => {
    const docsById = new Map(allDocuments.map((d) => [d.id, d.filename]));
    for (const chat of chats) {
      if (chat.titleGenerated) continue;
      const firstUser = chat.messages.find((m) => m.role === "user" && m.content.trim().length > 0);
      const firstAssistant = chat.messages.find(
        (m) => m.role === "assistant" && !m.isStreaming && !m.isError && m.content.trim().length > 0
      );
      if (!firstUser || !firstAssistant) continue;
      const filenames = chat.documentIds
        .map((id) => docsById.get(id))
        .filter((name): name is string => Boolean(name));
      void requestGeneratedChatTitle(chat.id, firstUser.content, firstAssistant.content, filenames);
    }
  }, [chats, allDocuments, requestGeneratedChatTitle]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const handleUploadFiles = async (fileInput: FileList | File[]) => {
    if (activeChat.botId) return;
    const selected = Array.from(fileInput);
    if (selected.length === 0) return;

    const targetChatId = activeChat.id;
    const unsupported = selected.filter((file) => !hasSupportedExtension(file.name));
    if (unsupported.length > 0) {
      const hasLegacyOffice = unsupported.some((f) => /\.(?:doc|ppt|xls)$/i.test(f.name));
      const legacyHint = hasLegacyOffice
        ? " Legacy .doc/.ppt/.xls files must be saved as .docx/.pptx/.xlsx or .pdf."
        : "";
      setUploadError(
        `Unsupported file type: ${unsupported.map((f) => f.name).join(", ")}.${legacyHint} Supported: PDF, DOCX, PPTX, XLSX, CSV, TSV, TXT, MD, HTML, JSON, XML, YAML.`
      );
    } else {
      setUploadError(null);
    }

    if (uploadDoneTimerRef.current !== null) {
      window.clearTimeout(uploadDoneTimerRef.current);
      uploadDoneTimerRef.current = null;
    }

    const validFiles = selected.filter((file) => hasSupportedExtension(file.name));
    let allSucceeded = validFiles.length > 0;
    for (const file of validFiles) {
      setUploadingFiles((prev) => [...prev, file.name]);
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
        const uploaded = await uploadDocument(file, (pct) => {
          networkPercent = Math.min(45, Math.max(10, Math.round(pct * 0.45)));
          setUploadProgress((prev) =>
            prev && prev.phase === "uploading" && prev.filename === file.name
              ? { ...prev, percent: Math.max(prev.percent, networkPercent) }
              : prev
          );
        });
        window.clearInterval(progressTimer);
        setChats((prev) =>
          prev.map((chat) =>
            chat.id === targetChatId && !chat.documentIds.includes(uploaded.id)
              ? {
                ...chat,
                title:
                  !chat.titleGenerated && chat.title === "New chat"
                    ? humanizeFilename(uploaded.filename)
                    : chat.title,
                documentIds: [uploaded.id, ...chat.documentIds],
                updatedAt: new Date().toISOString(),
              }
              : chat
          )
        );
      } catch (error) {
        window.clearInterval(progressTimer);
        allSucceeded = false;
        setUploadProgress(null);
        setUploadError(`${file.name}: ${extractErrorMessage(error)}`);
      } finally {
        window.clearInterval(progressTimer);
        setUploadingFiles((prev) => {
          const idx = prev.indexOf(file.name);
          if (idx === -1) return prev;
          return [...prev.slice(0, idx), ...prev.slice(idx + 1)];
        });
        await loadDocuments();
      }
    }

    if (allSucceeded) {
      const lastFilename = validFiles[validFiles.length - 1].name;
      setUploadProgress({ filename: lastFilename, percent: 100, phase: "completing" });
      uploadDoneTimerRef.current = window.setTimeout(() => {
        setUploadProgress({ filename: lastFilename, percent: 100, phase: "uploaded" });
        uploadDoneTimerRef.current = window.setTimeout(() => {
          setUploadProgress(null);
          uploadDoneTimerRef.current = null;
        }, 1800);
      }, 420);
    }
  };

  uploadFilesRef.current = handleUploadFiles;

  const resetWindowDrag = useCallback(() => {
    dragCounterRef.current = 0;
    setIsDraggingWindowFile(false);
  }, []);

  const handlePasteFromClipboard = async () => {
    try {
      if (typeof navigator.clipboard?.read === "function") {
        const items = await navigator.clipboard.read();
        const extractedFiles: File[] = [];
        for (const item of items) {
          const fileType = item.types.find((t) =>
            ["application/pdf", "text/markdown", "text/plain"].includes(t)
          );
          if (fileType === "application/pdf") {
            const blob = await item.getType(fileType);
            extractedFiles.push(new File([blob], "pasted-document.pdf", { type: fileType }));
          } else if (fileType === "text/markdown") {
            const blob = await item.getType(fileType);
            extractedFiles.push(new File([blob], "pasted-note.md", { type: fileType }));
          } else if (fileType === "text/plain") {
            const text = (await (await item.getType(fileType)).text()).trim();
            if (text) extractedFiles.push(buildPastedTextFile(text));
          }
        }
        if (extractedFiles.length > 0) {
          await uploadFilesRef.current(extractedFiles);
          return;
        }
      }

      if (typeof navigator.clipboard?.readText === "function") {
        const text = (await navigator.clipboard.readText()).trim();
        if (text) {
          await uploadFilesRef.current([buildPastedTextFile(text)]);
          return;
        }
      }
      setUploadError("Clipboard is empty. Copy a document or text snippet first.");
    } catch {
      setUploadError("Unable to read clipboard. Copy a PDF/TXT/MD file or allow clipboard access.");
    }
  };

  useEffect(() => {
    const onDragEnter = (event: DragEvent) => {
      if (isBotSessionRef.current || !hasTransferFiles(event.dataTransfer)) return;
      event.preventDefault();
      dragCounterRef.current += 1;
      setIsDraggingWindowFile(true);
    };

    const onDragOver = (event: DragEvent) => {
      if (isBotSessionRef.current || !hasTransferFiles(event.dataTransfer)) return;
      event.preventDefault();
      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = "copy";
      }
    };

    const onDragLeave = (event: DragEvent) => {
      if (isBotSessionRef.current || !hasTransferFiles(event.dataTransfer)) return;
      if (event.relatedTarget === null) {
        dragCounterRef.current = 0;
        setIsDraggingWindowFile(false);
        return;
      }
      dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
      if (dragCounterRef.current === 0) {
        setIsDraggingWindowFile(false);
      }
    };

    const onDrop = (event: DragEvent) => {
      if (isBotSessionRef.current || !hasTransferFiles(event.dataTransfer)) return;
      event.preventDefault();
      dragCounterRef.current = 0;
      setIsDraggingWindowFile(false);
      const files = extractTransferFiles(event.dataTransfer);
      if (files.length > 0) {
        void uploadFilesRef.current(files);
      }
    };

    const onPaste = (event: ClipboardEvent) => {
      if (isBotSessionRef.current) return;
      const files = extractTransferFiles(event.clipboardData);
      if (files.length > 0) {
        event.preventDefault();
        void uploadFilesRef.current(files);
      }
    };

    window.addEventListener("dragenter", onDragEnter);
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("drop", onDrop);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("dragenter", onDragEnter);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", onDrop);
      window.removeEventListener("paste", onPaste);
    };
  }, []);

  const handleStopStreaming = () => {
    abortRef.current?.abort();
  };

  const cleanupOrphanedDocs = async (candidateDocIds: string[], remainingChats: ChatSession[]) => {
    const stillReferenced = new Set(remainingChats.flatMap((chat) => chat.documentIds));
    const orphaned = candidateDocIds.filter((id) => !stillReferenced.has(id));
    for (const docId of orphaned) {
      try {
        await deleteDocument(docId);
      } catch {
        // Ignore already-deleted records
      }
    }
    if (orphaned.length > 0) {
      setAllDocuments((prev) => prev.filter((doc) => !orphaned.includes(doc.id)));
    }
  };

  const handleDeleteDocument = async (documentId: string) => {
    const targetChatId = activeChat.id;
    setDeletingDocId(documentId);
    setUploadError(null);
    try {
      const referencedElsewhere = chats.some(
        (chat) => chat.id !== targetChatId && chat.documentIds.includes(documentId)
      );
      if (!referencedElsewhere) {
        await deleteDocument(documentId);
        setAllDocuments((prev) => prev.filter((doc) => doc.id !== documentId));
      }
      setChats((prev) =>
        prev.map((chat) =>
          chat.id === targetChatId
            ? {
              ...chat,
              documentIds: chat.documentIds.filter((id) => id !== documentId),
              updatedAt: new Date().toISOString(),
            }
            : chat
        )
      );
    } catch (error) {
      setUploadError(extractErrorMessage(error));
    } finally {
      setDeletingDocId(null);
    }
  };

  const handleClearDocuments = async () => {
    const docIdsToRemove = [...activeChat.documentIds];
    if (docIdsToRemove.length === 0 || clearingDocs) return;
    const targetChatId = activeChat.id;
    setClearingDocs(true);
    setUploadError(null);
    try {
      const updatedChats = chats.map((chat) =>
        chat.id === targetChatId
          ? { ...chat, documentIds: [], updatedAt: new Date().toISOString() }
          : chat
      );
      setChats(updatedChats);
      await cleanupOrphanedDocs(docIdsToRemove, updatedChats);
    } catch (error) {
      setUploadError(extractErrorMessage(error));
    } finally {
      setClearingDocs(false);
    }
  };

  const handleNewChat = () => {
    if (isQuerying) return;
    setUploadError(null);
    // Reuse current chat cleanly if it is already empty with no documents
    if (activeChat.messages.length === 0 && activeChat.documentIds.length === 0) {
      return;
    }
    // Keep non-empty chats in localStorage history and prune any stale empty drafts
    const nextChat = createEmptyChat();
    setChats((prev) => {
      const preserved = prev.filter(
        (chat) => chat.id === activeChat.id || chat.messages.length > 0 || chat.documentIds.length > 0
      );
      return [nextChat, ...preserved];
    });
    setActiveChatId(nextChat.id);
  };

  const handleSelectChat = (chatId: string) => {
    if (isQuerying || chatId === activeChat.id) return;
    setUploadError(null);
    setChats((prev) =>
      prev.filter(
        (chat) => chat.id === chatId || chat.messages.length > 0 || chat.documentIds.length > 0
      )
    );
    setActiveChatId(chatId);
  };

  const handleDeleteChat = async (chatId: string) => {
    if (isQuerying) return;
    setUploadError(null);
    const target = chats.find((chat) => chat.id === chatId);
    if (!target) return;

    const remaining = chats.filter((chat) => chat.id !== chatId);
    let nextChats = remaining;
    let nextActiveId = activeChatId;

    if (remaining.length === 0) {
      const fresh = createEmptyChat();
      nextChats = [fresh];
      nextActiveId = fresh.id;
    } else if (chatId === activeChat.id) {
      nextActiveId = remaining[0].id;
    }

    setChats(nextChats);
    setActiveChatId(nextActiveId);
    if (!target.botId) {
      await cleanupOrphanedDocs(target.documentIds, nextChats);
    }
  };

  const handleSendQuestion = async (question: string, images: ImageAttachment[] = []) => {
    const trimmed = question.trim();
    const attached = images ?? [];
    if (!trimmed && attached.length === 0) return;

    const targetChatId = activeChat.id;
    const targetDocumentIds = [...activeChat.documentIds];
    const targetBotId = activeChat.botId;

    const userEntry: UiChatEntry = {
      id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      role: "user",
      content: trimmed || "Analyze the attached image(s).",
      ...(attached.length > 0 ? { images: attached } : {}),
    };
    const assistantId = `assistant-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const placeholderEntry: UiChatEntry = {
      id: assistantId,
      role: "assistant",
      content: "",
      isStreaming: true,
      stage: "searching",
    };

    const historyPayload: ChatMessage[] = activeChat.messages
      .filter((msg) => !msg.isError && msg.content.trim().length > 0)
      .slice(-10)
      .map((msg) => ({ role: msg.role, content: msg.content }));

    const activeFilenames = activeDocuments.map((doc) => doc.filename);
    const shouldGenerateTitle = !activeChat.titleGenerated;

    const updateChatMessages = (updater: (msgs: UiChatEntry[]) => UiChatEntry[]) => {
      setChats((prev) =>
        prev.map((chat) => {
          if (chat.id !== targetChatId) return chat;
          const nextMsgs = updater(chat.messages);
          return {
            ...chat,
            title: chat.titleGenerated ? chat.title : deriveProvisionalTitle(activeFilenames, chat.title),
            messages: nextMsgs,
            updatedAt: new Date().toISOString(),
          };
        })
      );
    };

    updateChatMessages((msgs) => [...msgs, userEntry, placeholderEntry]);
    setIsQuerying(true);

    const controller = new AbortController();
    abortRef.current = controller;

    // Drip-feed incoming streamed deltas at a smooth AI chatbot pace.
    let pendingText = "";
    let shownText = "";
    let streamFinished = false;
    let streamErrored = false;
    let finalPayload: RagQueryResponse | null = null;
    let earlyChunks: RetrievedChunk[] = [];

    const finishAssistantMessage = () => {
      const completedAnswer = finalPayload?.answer ?? shownText;
      updateChatMessages((msgs) =>
        msgs.map((msg) =>
          msg.id === assistantId
            ? {
              ...msg,
              content: completedAnswer,
              sources: finalPayload?.sources ?? [],
              chunks: finalPayload?.chunks ?? earlyChunks,
              isStreaming: false,
            }
            : msg
        )
      );
      setIsQuerying(false);
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      if (shouldGenerateTitle && completedAnswer.trim()) {
        const firstQuestion =
          activeChat.messages.find((m) => m.role === "user")?.content ?? question;
        const citedNames = finalPayload?.sources?.map((s) => s.filename).filter(Boolean) ?? [];
        void requestGeneratedChatTitle(
          targetChatId,
          firstQuestion,
          completedAnswer,
          citedNames.length > 0 ? citedNames : activeFilenames
        );
      }
    };

    const ticker = window.setInterval(() => {
      if (streamErrored) {
        window.clearInterval(ticker);
        return;
      }

      if (pendingText.length > 0) {
        const stepSize = pendingText.length > 140 ? 8 : pendingText.length > 45 ? 4 : 2;
        const nextSlice = pendingText.slice(0, stepSize);
        pendingText = pendingText.slice(stepSize);
        shownText += nextSlice;

        updateChatMessages((msgs) =>
          msgs.map((msg) => (msg.id === assistantId ? { ...msg, content: shownText } : msg))
        );
      } else if (streamFinished) {
        window.clearInterval(ticker);
        finishAssistantMessage();
      }
    }, 16);

    try {
      await streamRag(
        question,
        historyPayload,
        {
          onStatus: (stage) => {
            updateChatMessages((msgs) =>
              msgs.map((msg) => (msg.id === assistantId ? { ...msg, stage } : msg))
            );
          },
          onContext: (chunks) => {
            earlyChunks = chunks;
            updateChatMessages((msgs) =>
              msgs.map((msg) => (msg.id === assistantId ? { ...msg, chunks } : msg))
            );
          },
          onToken: (delta) => {
            pendingText += delta;
          },
          onDone: (payload) => {
            finalPayload = payload;
            if (shownText.length === 0 && pendingText.length === 0 && payload.answer) {
              pendingText = payload.answer;
            }
            streamFinished = true;
          },
          onError: (detail) => {
            streamErrored = true;
            window.clearInterval(ticker);
            updateChatMessages((msgs) =>
              msgs.map((msg) =>
                msg.id === assistantId
                  ? {
                    ...msg,
                    content: detail,
                    isStreaming: false,
                    isError: true,
                  }
                  : msg
              )
            );
            setIsQuerying(false);
          },
        },
        controller.signal,
        targetDocumentIds,
        attached.map(({ name, data_url }) => ({ name, data_url })),
        targetBotId
      );

      if (!streamErrored && !streamFinished) {
        streamFinished = true;
      }
    } catch (error) {
      window.clearInterval(ticker);
      streamErrored = true;
      const aborted = error instanceof DOMException && error.name === "AbortError";
      if (aborted) {
        const partial = (shownText + pendingText).trim() || "Generation stopped.";
        updateChatMessages((msgs) =>
          msgs.map((msg) =>
            msg.id === assistantId
              ? {
                ...msg,
                content: partial,
                chunks: earlyChunks,
                sources: [],
                isStreaming: false,
              }
              : msg
          )
        );
      } else {
        updateChatMessages((msgs) =>
          msgs.map((msg) =>
            msg.id === assistantId
              ? {
                ...msg,
                content: extractErrorMessage(error),
                isStreaming: false,
                isError: true,
              }
              : msg
          )
        );
      }
      setIsQuerying(false);
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
    }
  };

  const indexedDocCount =
    activeDocuments.length > 0
      ? activeDocuments.filter((doc) => doc.status === "indexed").length
      : (activeChat.botDocNames?.length ?? 0);
  const aiConfigured = health ? (health.ai_configured ?? health.openai_configured) : true;
  const handleCreateShareUrl = async (messageId?: string): Promise<string | null> => {
    const cleanMessages = activeChat.messages.filter((m) => !m.isError && !m.isStreaming);
    let selected = cleanMessages;

    if (messageId) {
      const idx = cleanMessages.findIndex((m) => m.id === messageId);
      if (idx === -1) return null;
      const target = cleanMessages[idx];
      const prevUser =
        idx > 0 && cleanMessages[idx - 1].role === "user" ? cleanMessages[idx - 1] : null;
      selected = prevUser ? [prevUser, target] : [target];
    }

    const shareable = selected.map((m) => ({
      id: m.id,
      role: m.role,
      content: m.content,
      ...(m.images && m.images.length > 0 ? { images: m.images } : {}),
      ...(m.sources && m.sources.length > 0 ? { sources: m.sources } : {}),
      ...(m.chunks && m.chunks.length > 0 ? { chunks: m.chunks } : {}),
    }));
    if (shareable.length === 0) return null;
    try {
      const shareId = await createSharedChat(activeChat.title, shareable);
      return `${window.location.origin}/?share=${encodeURIComponent(shareId)}`;
    } catch (error) {
      setUploadError(extractErrorMessage(error));
      return null;
    }
  };

  const handleExitSharedView = () => {
    setSharedChat(null);
    setShareError(null);
    const url = new URL(window.location.href);
    url.searchParams.delete("share");
    window.history.replaceState({}, "", url.pathname + url.search);
  };

  const hasSidebarAlert = Boolean(
    uploadError || (health && (health.status !== "ok" || health.database !== "connected" || !aiConfigured))
  );

  const handleOpenCreateBotPage = () => {
    window.history.pushState({}, "", "/?page=create-chatbot");
    setIsCreateBotPage(true);
  };

  const handleCloseCreateBotPage = () => {
    const nextUrl =
      activeChat.messages.length > 0 || activeChat.documentIds.length > 0 || activeChat.botId
        ? `/?chat=${encodeURIComponent(activeChat.id)}`
        : "/";
    window.history.pushState({}, "", nextUrl);
    setIsCreateBotPage(false);
  };

  if (isCreateBotPage) {
    const seenBotIds = new Set<string>();
    const createdBots = chats.filter((chat) => {
      if (!chat.botId || chat.botCreatedByMe === false) return false;
      if (seenBotIds.has(chat.botId)) return false;
      seenBotIds.add(chat.botId);
      return true;
    });
    return (
      <CreateBotPage
        theme={theme}
        createdBots={createdBots}
        onToggleTheme={() => setTheme((prev) => (prev === "light" ? "dark" : "light"))}
        onBack={handleCloseCreateBotPage}
        onBotCreated={(bot) => registerPersonalizedBotChat(bot, false)}
        onOpenBotChat={(bot) => {
          registerPersonalizedBotChat(bot, true);
          setIsCreateBotPage(false);
        }}
        onSelectCreatedBot={(chatId) => {
          handleSelectChat(chatId);
          setIsCreateBotPage(false);
        }}
        onDeleteCreatedBot={(chatId) => void handleDeleteChat(chatId)}
      />
    );
  }

  if (sharedChat || shareError) {
    return (
      <div className="relative flex h-dvh w-full overflow-hidden bg-white text-zinc-950 dark:bg-[#09090b] dark:text-zinc-100">
        {shareError ? (
          <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
            <p className="text-sm font-medium text-rose-600 dark:text-rose-400">{shareError}</p>
            <button
              type="button"
              onClick={handleExitSharedView}
              className="mt-4 rounded-[var(--rb-r-md)] border border-zinc-200 bg-zinc-50 px-3.5 py-1.5 text-xs font-medium text-zinc-900 transition hover:bg-zinc-100 dark:border-white/[0.1] dark:bg-white/[0.05] dark:text-zinc-100 dark:hover:bg-white/[0.1]"
            >
              Go to Simplora Knowledge Base
            </button>
          </div>
        ) : (
          <ChatPanel
            chatTitle={sharedChat?.title || "Shared chat"}
            messages={sharedChat?.messages ?? []}
            isQuerying={false}
            indexedDocCount={0}
            theme={theme}
            onToggleTheme={() => setTheme((prev) => (prev === "light" ? "dark" : "light"))}
            onSendQuestion={async () => { }}
            onStopStreaming={() => { }}
            onNewChat={handleExitSharedView}
            isSharedView
            onExitSharedView={handleExitSharedView}
          />
        )}
      </div>
    );
  }

  return (
    <div className="relative flex h-dvh w-full overflow-hidden bg-white text-zinc-950 dark:bg-[#09090b] dark:text-zinc-100">
      {isDraggingWindowFile && (
        <div className="pointer-events-none absolute inset-0 z-50 flex items-center justify-center bg-white/85 p-6 backdrop-blur-[2px] dark:bg-[#09090b]/85">
          <div className="rounded-[var(--rb-r-xl)] border border-dashed border-zinc-400 bg-zinc-50 px-8 py-6 text-center dark:border-white/25 dark:bg-[#111113]">
            <p className="text-sm font-medium text-zinc-950 dark:text-zinc-100">
              Drop files to upload
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              PDF, DOCX, PPTX, XLSX, CSV, TXT, or Markdown will be added to this chat
            </p>
          </div>
        </div>
      )}
      <DocumentSidebar
        documents={activeDocuments}
        chats={chats}
        activeChatId={activeChat.id}
        isBotSession={isBotSession}
        mobileOpen={isMobileSidebarOpen}
        onCloseMobile={() => setIsMobileSidebarOpen(false)}
        desktopOpen={isDesktopSidebarOpen}
        onToggleDesktop={() => setIsDesktopSidebarOpen((prev) => !prev)}
        sidebarWidth={sidebarWidth}
        onResizeWidth={setSidebarWidth}
        isQuerying={isQuerying}
        uploadingFiles={uploadingFiles}
        uploadProgress={uploadProgress}
        deletingDocId={deletingDocId}
        clearingDocs={clearingDocs}
        health={health}
        uploadError={uploadError}
        onDismissError={() => setUploadError(null)}
        onUploadFiles={handleUploadFiles}
        onPasteFromClipboard={() => void handlePasteFromClipboard()}
        onWindowDragReset={resetWindowDrag}
        onDeleteDocument={handleDeleteDocument}
        onClearDocuments={handleClearDocuments}
        onNewChat={() => {
          handleNewChat();
          setIsMobileSidebarOpen(false);
        }}
        onSelectChat={(chatId) => {
          handleSelectChat(chatId);
          setIsMobileSidebarOpen(false);
        }}
        onDeleteChat={(chatId) => void handleDeleteChat(chatId)}
      />
      <ChatPanel
        chatTitle={activeChat.title}
        messages={activeChat.messages}
        isQuerying={isQuerying}
        indexedDocCount={indexedDocCount}
        sidebarDocCount={activeDocuments.length}
        hasSidebarAlert={hasSidebarAlert}
        showDesktopSidebarToggle={!isDesktopSidebarOpen}
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === "light" ? "dark" : "light"))}
        onOpenSidebar={() => {
          if (window.matchMedia("(min-width: 768px)").matches) {
            setIsDesktopSidebarOpen(true);
          } else {
            setIsMobileSidebarOpen(true);
          }
        }}
        onSendQuestion={handleSendQuestion}
        onStopStreaming={handleStopStreaming}
        onNewChat={handleNewChat}
        onCreateShareUrl={handleCreateShareUrl}
        onOpenCreateBot={handleOpenCreateBotPage}
        onUploadFiles={isBotSession ? undefined : handleUploadFiles}
        isUploading={uploadingFiles.length > 0}
      />
    </div>
  );
}

export default App;
