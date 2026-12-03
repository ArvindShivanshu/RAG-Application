import { useCallback, useEffect, useRef, useState } from "react";

import {
  clearDocuments,
  deleteDocument,
  extractErrorMessage,
  fetchDocuments,
  fetchHealth,
  streamRag,
  uploadDocument,
} from "./api/client";
import { ChatPanel } from "./components/ChatPanel";
import { DocumentSidebar } from "./components/DocumentSidebar";
import type {
  ChatMessage,
  DocumentRecord,
  HealthStatus,
  RagQueryResponse,
  RetrievedChunk,
  UiChatEntry,
} from "./types/rag";

const ALLOWED_EXTENSIONS = [".pdf", ".txt", ".md"];

function hasSupportedExtension(filename: string): boolean {
  const lower = filename.toLowerCase();
  return ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export function App() {
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [uploadingFiles, setUploadingFiles] = useState<string[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(false);
  const [deletingDocId, setDeletingDocId] = useState<string | null>(null);
  const [clearingDocs, setClearingDocs] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [messages, setMessages] = useState<UiChatEntry[]>([]);
  const [isQuerying, setIsQuerying] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  const loadDocuments = useCallback(async () => {
    setLoadingDocs(true);
    try {
      const response = await fetchDocuments();
      setDocuments(response.documents);
    } catch (error) {
      setUploadError(extractErrorMessage(error));
    } finally {
      setLoadingDocs(false);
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
    void loadDocuments();
    void loadHealth();
  }, [loadDocuments, loadHealth]);

  useEffect(() => {
    const hasInFlight = documents.some(
      (doc) => doc.status === "pending" || doc.status === "processing"
    );
    if (!hasInFlight) return undefined;

    const timer = window.setInterval(() => {
      void loadDocuments();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [documents, loadDocuments]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const handleUploadFiles = async (fileInput: FileList | File[]) => {
    const selected = Array.from(fileInput);
    if (selected.length === 0) return;

    const unsupported = selected.filter((file) => !hasSupportedExtension(file.name));
    if (unsupported.length > 0) {
      setUploadError(
        `Unsupported file type: ${unsupported.map((f) => f.name).join(", ")}. Allowed: .pdf, .txt, .md.`
      );
    } else {
      setUploadError(null);
    }

    const validFiles = selected.filter((file) => hasSupportedExtension(file.name));
    for (const file of validFiles) {
      setUploadingFiles((prev) => [...prev, file.name]);
      try {
        await uploadDocument(file);
      } catch (error) {
        setUploadError(`${file.name}: ${extractErrorMessage(error)}`);
      } finally {
        setUploadingFiles((prev) => {
          const idx = prev.indexOf(file.name);
          if (idx === -1) return prev;
          return [...prev.slice(0, idx), ...prev.slice(idx + 1)];
        });
        await loadDocuments();
      }
    }
  };

  const handleStopStreaming = () => {
    abortRef.current?.abort();
  };

  const handleDeleteDocument = async (documentId: string) => {
    setDeletingDocId(documentId);
    setUploadError(null);
    try {
      await deleteDocument(documentId);
      setDocuments((prev) => prev.filter((doc) => doc.id !== documentId));
    } catch (error) {
      setUploadError(extractErrorMessage(error));
    } finally {
      setDeletingDocId(null);
    }
  };

  const handleClearDocuments = async () => {
    if (documents.length === 0 || clearingDocs) return;
    setClearingDocs(true);
    setUploadError(null);
    try {
      await clearDocuments();
      setDocuments([]);
    } catch (error) {
      setUploadError(extractErrorMessage(error));
    } finally {
      setClearingDocs(false);
    }
  };

  const handleSendQuestion = async (question: string) => {
    const userEntry: UiChatEntry = {
      id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      role: "user",
      content: question,
    };
    const assistantId = `assistant-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const placeholderEntry: UiChatEntry = {
      id: assistantId,
      role: "assistant",
      content: "",
      isStreaming: true,
      stage: "searching",
    };

    const historyPayload: ChatMessage[] = messages
      .filter((msg) => !msg.isError && msg.content.trim().length > 0)
      .slice(-10)
      .map((msg) => ({ role: msg.role, content: msg.content }));

    setMessages((prev) => [...prev, userEntry, placeholderEntry]);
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
      setMessages((prev) =>
        prev.map((msg) =>
          msg.id === assistantId
            ? {
                ...msg,
                content: finalPayload?.answer ?? shownText,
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

        setMessages((prev) =>
          prev.map((msg) =>
            msg.id === assistantId ? { ...msg, content: shownText } : msg
          )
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
            setMessages((prev) =>
              prev.map((msg) => (msg.id === assistantId ? { ...msg, stage } : msg))
            );
          },
          onContext: (chunks) => {
            earlyChunks = chunks;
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
            setMessages((prev) =>
              prev.map((msg) =>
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
        controller.signal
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
        setMessages((prev) =>
          prev.map((msg) =>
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
        setMessages((prev) =>
          prev.map((msg) =>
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

  const indexedDocCount = documents.filter((doc) => doc.status === "indexed").length;

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-[#090d16] text-slate-100 md:flex-row">
      <DocumentSidebar
        documents={documents}
        uploadingFiles={uploadingFiles}
        loadingDocs={loadingDocs}
        deletingDocId={deletingDocId}
        clearingDocs={clearingDocs}
        health={health}
        uploadError={uploadError}
        onDismissError={() => setUploadError(null)}
        onUploadFiles={handleUploadFiles}
        onDeleteDocument={handleDeleteDocument}
        onClearDocuments={handleClearDocuments}
        onRefresh={async () => {
          await Promise.all([loadDocuments(), loadHealth()]);
        }}
      />
      <ChatPanel
        messages={messages}
        isQuerying={isQuerying}
        indexedDocCount={indexedDocCount}
        onSendQuestion={handleSendQuestion}
        onStopStreaming={handleStopStreaming}
        onClearChat={() => {
          abortRef.current?.abort();
          setMessages([]);
        }}
      />
    </div>
  );
}

export default App;
