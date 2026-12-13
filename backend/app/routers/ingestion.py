"""FastAPI router for document upload and ingestion status endpoints."""

from __future__ import annotations

import re
import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, File, Header, HTTPException, Query, UploadFile, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.ingestion_service import (
    FileTooLargeError,
    IngestionError,
    clear_documents,
    delete_document,
    ingest_file,
    list_documents,
    validate_filename_and_extension,
)
from app.schemas import DocumentDeleteResponse, DocumentListResponse, DocumentRead

router = APIRouter(prefix="/api/ingest", tags=["ingestion"])

_READ_CHUNK_BYTES = 64 * 1024
_WORKSPACE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{8,64}$")


def _require_workspace_id(x_workspace_id: str | None) -> str:
    """Validate and return a non-empty workspace identifier."""
    cleaned = x_workspace_id.strip() if x_workspace_id else ""
    if not cleaned or not _WORKSPACE_ID_RE.fullmatch(cleaned):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Valid X-Workspace-Id header is required.",
        )
    return cleaned


async def _read_upload_bounded(upload: UploadFile, max_bytes: int) -> bytes:
    """Read an uploaded file in chunks while enforcing the maximum upload size."""
    chunks: list[bytes] = []
    total_bytes = 0

    while True:
        chunk = await upload.read(_READ_CHUNK_BYTES)
        if not chunk:
            break
        total_bytes += len(chunk)
        if total_bytes > max_bytes:
            raise FileTooLargeError(settings.max_upload_size_mb)
        chunks.append(chunk)

    return b"".join(chunks)


@router.post(
    "/upload",
    response_model=DocumentRead,
    status_code=status.HTTP_201_CREATED,
    summary="Upload and index a document (.pdf, .docx, .pptx, .xlsx, .csv, .txt, .md, ...)",
)
async def upload_document(
    file: Annotated[UploadFile, File(...)],
    db: Annotated[AsyncSession, Depends(get_db)],
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-Id", max_length=64)] = None,
) -> DocumentRead:
    """Accept an uploaded file, extract text, chunk, embed, and store in PostgreSQL."""
    max_bytes = settings.max_upload_size_mb * 1024 * 1024
    workspace_id = _require_workspace_id(x_workspace_id)
    try:
        validate_filename_and_extension(file.filename)
        data = await _read_upload_bounded(file, max_bytes)
        document = await ingest_file(
            db,
            filename=file.filename,
            content_type=file.content_type,
            data=data,
            workspace_id=workspace_id,
        )
    except IngestionError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    finally:
        await file.close()

    return DocumentRead.model_validate(document)


@router.get(
    "/documents",
    response_model=DocumentListResponse,
    summary="List uploaded documents and their indexing status",
)
async def get_documents(
    db: Annotated[AsyncSession, Depends(get_db)],
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
    include_ids: Annotated[list[uuid.UUID] | None, Query()] = None,
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-Id", max_length=64)] = None,
) -> DocumentListResponse:
    """List ingested documents ordered by upload timestamp (newest first)."""
    workspace_id = _require_workspace_id(x_workspace_id)
    documents, total = await list_documents(
        db,
        limit=limit,
        offset=offset,
        workspace_id=workspace_id,
        include_ids=include_ids,
    )
    return DocumentListResponse(
        documents=[DocumentRead.model_validate(doc) for doc in documents],
        total=total,
    )


@router.delete(
    "/documents",
    response_model=DocumentDeleteResponse,
    summary="Clear all uploaded documents and their indexed chunks",
)
async def clear_all_documents(
    db: Annotated[AsyncSession, Depends(get_db)],
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-Id", max_length=64)] = None,
) -> DocumentDeleteResponse:
    """Remove uploaded documents and vector chunks for the caller's workspace."""
    workspace_id = _require_workspace_id(x_workspace_id)
    deleted_count = await clear_documents(db, workspace_id=workspace_id)
    return DocumentDeleteResponse(deleted_count=deleted_count)


@router.delete(
    "/documents/{document_id}",
    response_model=DocumentDeleteResponse,
    summary="Delete a single uploaded document and its indexed chunks",
)
async def remove_document(
    document_id: uuid.UUID,
    db: Annotated[AsyncSession, Depends(get_db)],
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-Id", max_length=64)] = None,
) -> DocumentDeleteResponse:
    """Remove one uploaded document and its chunks by ID."""
    workspace_id = _require_workspace_id(x_workspace_id)
    deleted = await delete_document(db, document_id, workspace_id=workspace_id)
    if not deleted:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Document not found.",
        )
    return DocumentDeleteResponse(deleted_count=1)
