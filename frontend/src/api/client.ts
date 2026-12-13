import axios from "axios";

import type {
  ChatMessage,
  DocumentListResponse,
  DocumentRecord,
  HealthStatus,
  RagQueryResponse,
  RetrievedChunk,
  StreamStage,
} from "../types/rag";

export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "/api";
const WORKSPACE_ID_STORAGE_KEY = "rag_workspace_id_v1";

export function getWorkspaceId(): string {
  try {
    const existing = window.localStorage.getItem(WORKSPACE_ID_STORAGE_KEY);
    if (existing && existing.trim()) return existing.trim();
    const generated =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `ws-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(WORKSPACE_ID_STORAGE_KEY, generated);
    return generated;
  } catch {
    return "default-session";
  }
}

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 60000,
});

apiClient.interceptors.request.use((config) => {
  config.headers.set("X-Workspace-Id", getWorkspaceId());
  return config;
});

export async function fetchHealth(): Promise<HealthStatus> {
  const { data } = await apiClient.get<HealthStatus>("/health", {
    validateStatus: (status) => status === 200 || status === 503,
  });
  return data;
}

export async function fetchDocuments(includeIds: string[] = []): Promise<DocumentListResponse> {
  const params = new URLSearchParams();
  for (const id of includeIds) {
    if (id) params.append("include_ids", id);
  }
  const query = params.toString();
  const { data } = await apiClient.get<DocumentListResponse>(
    query ? `/ingest/documents?${query}` : "/ingest/documents"
  );
  return data;
}

export async function deleteDocument(documentId: string): Promise<{ deleted_count: number }> {
  const { data } = await apiClient.delete<{ deleted_count: number }>(
    `/ingest/documents/${encodeURIComponent(documentId)}`
  );
  return data;
}

export async function clearDocuments(): Promise<{ deleted_count: number }> {
  const { data } = await apiClient.delete<{ deleted_count: number }>("/ingest/documents");
  return data;
}

export async function uploadDocument(
  file: File,
  onProgress?: (percent: number) => void
): Promise<DocumentRecord> {
  const formData = new FormData();
  formData.append("file", file);

  const { data } = await apiClient.post<DocumentRecord>("/ingest/upload", formData, {
    timeout: 300000,
    headers: {
      "Content-Type": "multipart/form-data",
    },
    onUploadProgress: (event) => {
      if (!onProgress || !event.total) return;
      const pct = Math.min(100, Math.round((event.loaded * 100) / event.total));
      onProgress(pct);
    },
  });
  return data;
}

export async function queryRag(
  question: string,
  chatHistory: ChatMessage[] = [],
  documentIds?: string[]
): Promise<RagQueryResponse> {
  const { data } = await apiClient.post<RagQueryResponse>("/rag/query", {
    question,
    chat_history: chatHistory,
    ...(documentIds !== undefined ? { document_ids: documentIds } : {}),
  });
  return data;
}

export async function fetchChatTitle(
  question: string,
  answer: string,
  filenames: string[] = []
): Promise<string> {
  const { data } = await apiClient.post<{ title: string }>("/rag/title", {
    question,
    answer,
    filenames,
  });
  return data.title;
}

export interface SharedChatPayload {
  share_id: string;
  title: string;
  messages: Array<{
    id: string;
    role: "user" | "assistant";
    content: string;
    images?: Array<{ id: string; name: string; data_url: string }>;
    sources?: Array<{
      document_id: string;
      filename: string;
      chunk_indices: number[];
      max_similarity_score: number;
    }>;
    chunks?: RetrievedChunk[];
  }>;
  created_at: string;
}

export async function createSharedChat(
  title: string,
  messages: SharedChatPayload["messages"]
): Promise<string> {
  const { data } = await apiClient.post<{ share_id: string }>("/rag/share", {
    title,
    messages,
  });
  return data.share_id;
}

export async function fetchSharedChat(shareId: string): Promise<SharedChatPayload> {
  const { data } = await apiClient.get<SharedChatPayload>(
    `/rag/share/${encodeURIComponent(shareId)}`
  );
  return data;
}

export interface PersonalizedBotResponse {
  bot_id: string;
  title: string;
  document_ids: string[];
  doc_names: string[];
  created_at: string;
}

export async function createPersonalizedBot(
  documentIds: string[],
  title?: string
): Promise<PersonalizedBotResponse> {
  const { data } = await apiClient.post<PersonalizedBotResponse>("/rag/bots", {
    document_ids: documentIds,
    ...(title?.trim() ? { title: title.trim() } : {}),
  });
  return data;
}

export async function fetchPersonalizedBot(botId: string): Promise<PersonalizedBotResponse> {
  const { data } = await apiClient.get<PersonalizedBotResponse>(
    `/rag/bots/${encodeURIComponent(botId)}`
  );
  return data;
}

export interface StreamRagCallbacks {
  onStatus?: (stage: StreamStage) => void;
  onContext?: (chunks: RetrievedChunk[]) => void;
  onToken?: (delta: string) => void;
  onDone?: (payload: RagQueryResponse) => void;
  onError?: (detail: string) => void;
}

export async function streamRag(
  question: string,
  chatHistory: ChatMessage[],
  callbacks: StreamRagCallbacks,
  signal?: AbortSignal,
  documentIds?: string[],
  images: Array<{ name?: string; data_url: string }> = [],
  botId?: string
): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/rag/stream`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Workspace-Id": getWorkspaceId(),
    },
    body: JSON.stringify({
      question,
      chat_history: chatHistory,
      ...(documentIds !== undefined ? { document_ids: documentIds } : {}),
      ...(botId ? { bot_id: botId } : {}),
      ...(images.length > 0 ? { images } : {}),
    }),
    signal,
  });

  if (!response.ok || !response.body) {
    let detail =
      response.status === 504
        ? "The request timed out on the server. Try a simpler question or smaller document."
        : `Request failed with status ${response.status}`;
    try {
      const payload = (await response.json()) as { detail?: string };
      if (payload.detail) detail = payload.detail;
    } catch {
      // Ignore non-JSON error bodies
    }
    throw new Error(detail);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const processEventBlock = (rawBlock: string) => {
    const lines = rawBlock.split("\n");
    let eventName = "message";
    const dataLines: string[] = [];

    for (const rawLine of lines) {
      const line = rawLine.replace(/\r$/, "");
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trimStart());
      }
    }

    if (dataLines.length === 0) return;
    const parsed = JSON.parse(dataLines.join("\n")) as Record<string, unknown>;

    if (eventName === "status" && typeof parsed.stage === "string") {
      callbacks.onStatus?.(parsed.stage as StreamStage);
    } else if (eventName === "context" && Array.isArray(parsed.chunks)) {
      callbacks.onContext?.(parsed.chunks as RetrievedChunk[]);
    } else if (eventName === "token" && typeof parsed.delta === "string") {
      callbacks.onToken?.(parsed.delta);
    } else if (eventName === "done") {
      callbacks.onDone?.(parsed as unknown as RagQueryResponse);
    } else if (eventName === "error") {
      const detail =
        typeof parsed.detail === "string" ? parsed.detail : "Streaming generation failed.";
      callbacks.onError?.(detail);
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    let separatorIdx = buffer.indexOf("\n\n");
    while (separatorIdx !== -1) {
      const rawBlock = buffer.slice(0, separatorIdx);
      buffer = buffer.slice(separatorIdx + 2);
      if (rawBlock.trim()) {
        processEventBlock(rawBlock);
      }
      separatorIdx = buffer.indexOf("\n\n");
    }
  }

  if (buffer.trim()) {
    processEventBlock(buffer);
  }
}

export function extractErrorMessage(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as
      | { detail?: unknown; error?: { message?: unknown } }
      | undefined;
    if (typeof data?.detail === "string" && data.detail.trim()) {
      return data.detail;
    }
    if (error.response?.status === 413) {
      return "File exceeds the server upload payload limit (4.5 MB on Vercel serverless deployments). Try a smaller or split file.";
    }
    if (error.response?.status === 504) {
      return "The upload timed out on the server while indexing. Try a smaller document.";
    }
    if (typeof data?.error?.message === "string" && data.error.message.trim()) {
      return `${data.error.message} (HTTP ${error.response?.status ?? 500})`;
    }
    if (error.message) {
      return error.message;
    }
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return "An unexpected error occurred.";
}
