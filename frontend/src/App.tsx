import { useCallback, useEffect, useState } from "react";

import {
  extractErrorMessage,
  fetchDocuments,
  fetchHealth,
  queryRag,
  uploadDocument,
} from "./api/client";
import { ChatPanel } from "./components/ChatPanel";
import { DocumentSidebar } from "./components/DocumentSidebar";
import type { ChatMessage, DocumentRecord, HealthStatus, UiChatEntry } from "./types/rag";

const ALLOWED_EXTENSIONS = [".pdf", ".txt", ".md"];

function hasSupportedExtension(filename: string): boolean {
  const lower = filename.toLowerCase();
  return ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export function App() {
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [uploadingFiles, setUploadingFiles] = useState<string[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [messages, setMessages] = useState<UiChatEntry[]>([]);
  const [isQuerying, setIsQuerying] = useState(false);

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

  const handleSendQuestion = async (question: string) => {
    const userEntry: UiChatEntry = {
      id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      role: "user",
      content: question,
    };

    const historyPayload: ChatMessage[] = messages
      .filter((msg) => !msg.isError)
      .slice(-10)
      .map((msg) => ({ role: msg.role, content: msg.content }));

    setMessages((prev) => [...prev, userEntry]);
    setIsQuerying(true);

    try {
      const response = await queryRag(question, historyPayload);
      const assistantEntry: UiChatEntry = {
        id: `assistant-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        role: "assistant",
        content: response.answer,
        sources: response.sources,
        chunks: response.chunks,
      };
      setMessages((prev) => [...prev, assistantEntry]);
    } catch (error) {
      const errEntry: UiChatEntry = {
        id: `error-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        role: "assistant",
        content: extractErrorMessage(error),
        isError: true,
      };
      setMessages((prev) => [...prev, errEntry]);
    } finally {
      setIsQuerying(false);
    }
  };

  const indexedDocCount = documents.filter((doc) => doc.status === "indexed").length;

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-white text-slate-900 md:flex-row">
      <DocumentSidebar
        documents={documents}
        uploadingFiles={uploadingFiles}
        loadingDocs={loadingDocs}
        health={health}
        uploadError={uploadError}
        onDismissError={() => setUploadError(null)}
        onUploadFiles={handleUploadFiles}
        onRefresh={async () => {
          await Promise.all([loadDocuments(), loadHealth()]);
        }}
      />
      <ChatPanel
        messages={messages}
        isQuerying={isQuerying}
        indexedDocCount={indexedDocCount}
        onSendQuestion={handleSendQuestion}
        onClearChat={() => setMessages([])}
      />
    </div>
  );
}

export default App;
