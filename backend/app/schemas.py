"""Pydantic response schemas for document ingestion endpoints."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict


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
