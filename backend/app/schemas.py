"""Pydantic request and response schemas for ingestion and RAG endpoints."""

from __future__ import annotations

import re
import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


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


_IMAGE_DATA_URL_RE = re.compile(
    r"^data:image/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$",
    re.IGNORECASE,
)


class ImageAttachment(BaseModel):
    """An inline base64 data-URL image attached to a chat query."""

    name: str | None = Field(default=None, max_length=255)
    data_url: str = Field(min_length=24, max_length=8_000_000)

    @field_validator("data_url", mode="before")
    @classmethod
    def _validate_data_url(cls, value: str) -> str:
        cleaned = value.strip()
        if not _IMAGE_DATA_URL_RE.match(cleaned):
            raise ValueError("Image attachment must be a base64 PNG, JPEG, WEBP, or GIF data URL.")
        return cleaned


class RagQueryRequest(BaseModel):
    """Request body for querying the RAG pipeline."""

    question: str = Field(default="", max_length=4000)
    chat_history: list[ChatMessage] = Field(default_factory=list, max_length=20)
    document_ids: list[uuid.UUID] | None = None
    bot_id: str | None = Field(default=None, max_length=64)
    images: list[ImageAttachment] = Field(default_factory=list, max_length=4)

    @field_validator("question", mode="before")
    @classmethod
    def _validate_question(cls, value: str) -> str:
        return value.strip() if isinstance(value, str) else ""

    @model_validator(mode="after")
    def _ensure_question_or_images(self) -> RagQueryRequest:
        if not self.question and not self.images:
            raise ValueError("Question must not be empty.")
        if not self.question and self.images:
            self.question = "Analyze the attached image(s)."
        return self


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


class SharedChatMessage(BaseModel):
    """Serializable message entry stored in a read-only shared chat snapshot."""

    id: str = Field(min_length=1, max_length=120)
    role: Literal["user", "assistant"]
    content: str = Field(default="", max_length=50000)
    images: list[ImageAttachment] = Field(default_factory=list, max_length=4)
    sources: list[CitedSource] = Field(default_factory=list)
    chunks: list[RetrievedChunk] = Field(default_factory=list)


class ShareChatRequest(BaseModel):
    """Payload to create a read-only shareable link for a chat conversation."""

    title: str = Field(default="Shared chat", max_length=200)
    messages: list[SharedChatMessage] = Field(min_length=1, max_length=200)


class ShareChatResponse(BaseModel):
    """Identifier returned when creating a shareable chat link."""

    share_id: str


class SharedChatRead(BaseModel):
    """Read-only shared chat snapshot returned to link viewers."""

    share_id: str
    title: str
    messages: list[SharedChatMessage]
    created_at: datetime


class PersonalizedBotCreateRequest(BaseModel):
    """Payload to create a shareable personalized chatbot bound to uploaded documents."""

    title: str | None = Field(default=None, max_length=200)
    document_ids: list[uuid.UUID] = Field(min_length=1, max_length=20)


class PersonalizedBotResponse(BaseModel):
    """Metadata for a shareable personalized chatbot."""

    bot_id: str
    title: str
    document_ids: list[uuid.UUID]
    doc_names: list[str]
    created_at: datetime
