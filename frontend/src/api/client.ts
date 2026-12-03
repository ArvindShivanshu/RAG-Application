import axios from "axios";

import type {
  ChatMessage,
  DocumentListResponse,
  DocumentRecord,
  HealthStatus,
  RagQueryResponse,
} from "../types/rag";

export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "/api";

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 60000,
});

export async function fetchHealth(): Promise<HealthStatus> {
  const { data } = await apiClient.get<HealthStatus>("/health");
  return data;
}

export async function fetchDocuments(): Promise<DocumentListResponse> {
  const { data } = await apiClient.get<DocumentListResponse>("/ingest/documents");
  return data;
}

export async function uploadDocument(file: File): Promise<DocumentRecord> {
  const formData = new FormData();
  formData.append("file", file);

  const { data } = await apiClient.post<DocumentRecord>("/ingest/upload", formData, {
    headers: {
      "Content-Type": "multipart/form-data",
    },
  });
  return data;
}

export async function queryRag(
  question: string,
  chatHistory: ChatMessage[] = []
): Promise<RagQueryResponse> {
  const { data } = await apiClient.post<RagQueryResponse>("/rag/query", {
    question,
    chat_history: chatHistory,
  });
  return data;
}

export function extractErrorMessage(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const detail = error.response?.data?.detail;
    if (typeof detail === "string" && detail.trim()) {
      return detail;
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
