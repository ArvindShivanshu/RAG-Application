export type DocumentStatus = "pending" | "processing" | "indexed" | "failed" | string;

export interface DocumentRecord {
  id: string;
  filename: string;
  content_type: string;
  file_size_bytes: number;
  uploaded_at: string;
  status: DocumentStatus;
  chunk_count: number;
  error_message: string | null;
  source_metadata: Record<string, unknown>;
}

export interface DocumentListResponse {
  documents: DocumentRecord[];
  total: number;
}

export type ChatRole = "user" | "assistant";

export interface ChatMessage {
  role: ChatRole;
  content: string;
}

export interface RetrievedChunk {
  chunk_id: string;
  document_id: string;
  filename: string;
  chunk_index: number;
  similarity_score: number;
  content: string;
  source_metadata: Record<string, unknown>;
}

export interface CitedSource {
  document_id: string;
  filename: string;
  chunk_indices: number[];
  max_similarity_score: number;
}

export interface RagQueryResponse {
  answer: string;
  sources: CitedSource[];
  chunks: RetrievedChunk[];
}

export interface HealthStatus {
  status: "ok" | "degraded";
  service: string;
  environment: string;
  database: "connected" | "unavailable";
  pgvector_enabled: boolean;
  pgvector_version: string | null;
  llm_provider?: "gemini" | "openai" | string;
  ai_configured?: boolean;
  gemini_configured?: boolean;
  openai_configured: boolean;
}

export type StreamStage = "searching" | "generating";

export interface ImageAttachment {
  id: string;
  name: string;
  data_url: string;
}

export interface UiChatEntry {
  id: string;
  role: ChatRole;
  content: string;
  images?: ImageAttachment[];
  sources?: CitedSource[];
  chunks?: RetrievedChunk[];
  isStreaming?: boolean;
  stage?: StreamStage;
  isError?: boolean;
}

export interface ChatSession {
  id: string;
  title: string;
  titleGenerated?: boolean;
  messages: UiChatEntry[];
  documentIds: string[];
  botId?: string;
  botDocNames?: string[];
  botCreatedByMe?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PersonalizedBotPayload {
  bot_id: string;
  title: string;
  document_ids: string[];
  doc_names: string[];
  created_at: string;
}
