"""Pydantic request and response schemas for ingestion and RAG endpoints."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


class DocumentRead(BaseModel):
    """Serialized representation of an uploaded document and its indexing status."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    filename: str
    content_type: str
    file_size_bytes: int
    uploaded_at: datetime
    status: str
    chunk_count: int
    error_message: str | None = None
    source_metadata: dict[str, Any]


class DocumentListResponse(BaseModel):
    """Response payload for listing uploaded documents."""

    documents: list[DocumentRead]
    total: int


class DocumentDeleteResponse(BaseModel):
    """Response payload returned after deleting one or all uploaded documents."""

    deleted_count: int


class ChatMessage(BaseModel):
    """A single prior conversation turn passed into the RAG query endpoint."""

    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=8000)

    @field_validator("content", mode="before")
    @classmethod
    def _validate_content(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Chat message content must not be empty.")
        return cleaned


class RagQueryRequest(BaseModel):
    """Request body for querying the RAG pipeline."""

    question: str = Field(min_length=1, max_length=4000)
    chat_history: list[ChatMessage] = Field(default_factory=list, max_length=20)
    document_ids: list[uuid.UUID] | None = None

    @field_validator("question", mode="before")
    @classmethod
    def _validate_question(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Question must not be empty.")
        return cleaned


class RetrievedChunk(BaseModel):
    """A matching document chunk retrieved via pgvector cosine similarity."""

    chunk_id: uuid.UUID
    document_id: uuid.UUID
    filename: str
    chunk_index: int
    similarity_score: float
    content: str
    source_metadata: dict[str, Any]


class CitedSource(BaseModel):
    """Aggregated source document citation derived from retrieved chunks."""

    document_id: uuid.UUID
    filename: str
    chunk_indices: list[int]
    max_similarity_score: float


class RagQueryResponse(BaseModel):
    """Response payload returned by POST /api/rag/query."""

    answer: str
    sources: list[CitedSource]
    chunks: list[RetrievedChunk]


class ChatTitleRequest(BaseModel):
    """Request payload for generating a concise chat session title."""

    question: str = Field(min_length=1, max_length=2000)
    answer: str = Field(default="", max_length=8000)
    filenames: list[str] = Field(default_factory=list, max_length=20)


class ChatTitleResponse(BaseModel):
    """Concise generated title for a chat conversation."""

    title: str
