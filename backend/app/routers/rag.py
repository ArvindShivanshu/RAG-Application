"""FastAPI router for RAG retrieval and answer generation endpoints."""

from __future__ import annotations

import json
import re
import secrets
import uuid
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Header, HTTPException, status
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import Document, DocumentStatus, PersonalizedBot, SharedChat
from app.rag_service import (
    RagError,
    answer_question,
    generate_chat_title,
    stream_answer_question,
)
from app.schemas import (
    ChatTitleRequest,
    ChatTitleResponse,
    PersonalizedBotCreateRequest,
    PersonalizedBotResponse,
    RagQueryRequest,
    RagQueryResponse,
    ShareChatRequest,
    ShareChatResponse,
    SharedChatRead,
)

router = APIRouter(prefix="/api/rag", tags=["rag"])


def _format_sse(event: str, data: dict[str, Any]) -> str:
    """Serialize a named Server-Sent Event payload."""
    return f"event: {event}\ndata: {json.dumps(data)}\n\n"


def _humanize_bot_title(doc_names: list[str]) -> str:
    """Derive a clean chatbot title from uploaded document filenames."""
    if not doc_names:
        return "Document Assistant"
    stem = Path(doc_names[0]).stem
    cleaned = re.sub(r"[-_]+", " ", stem).strip()
    cleaned = re.sub(r"\s+", " ", cleaned)
    base_title = cleaned.title() if cleaned else "Document Assistant"
    if len(base_title) > 160:
        base_title = base_title[:157].rstrip() + "..."
    if len(doc_names) > 1:
        return f"{base_title} (+{len(doc_names) - 1} more)"
    return base_title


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


async def _resolve_query_scope(
    db: AsyncSession,
    payload: RagQueryRequest,
    x_workspace_id: str | None,
) -> tuple[list[uuid.UUID] | None, str | None]:
    """Resolve document_ids and workspace filter, honoring verified personalized bot links."""
    if payload.bot_id and payload.bot_id.strip():
        bot = await db.get(PersonalizedBot, payload.bot_id.strip())
        if bot is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Personalized chatbot not found or expired.",
            )
        return [uuid.UUID(doc_id) for doc_id in bot.document_ids], None
    return payload.document_ids, _require_workspace_id(x_workspace_id)


@router.post(
    "/query",
    response_model=RagQueryResponse,
    summary="Ask a question grounded in uploaded documents",
)
async def query_rag(
    payload: RagQueryRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-Id", max_length=64)] = None,
) -> RagQueryResponse:
    """Embed the question, retrieve top-4 pgvector chunks, and generate a cited answer."""
    try:
        effective_doc_ids, effective_workspace_id = await _resolve_query_scope(
            db, payload, x_workspace_id
        )
        extra_kwargs: dict[str, Any] = {}
        if payload.images:
            extra_kwargs["images"] = payload.images
        if effective_workspace_id:
            extra_kwargs["workspace_id"] = effective_workspace_id
        return await answer_question(
            db,
            question=payload.question,
            chat_history=payload.chat_history,
            document_ids=effective_doc_ids,
            **extra_kwargs,
        )
    except RagError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@router.post(
    "/stream",
    summary="Stream a grounded RAG answer via Server-Sent Events (SSE)",
)
async def stream_rag(
    payload: RagQueryRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-Id", max_length=64)] = None,
) -> StreamingResponse:
    """Stream status updates, retrieved chunks, LLM answer tokens, and cited sources."""

    effective_doc_ids, effective_workspace_id = await _resolve_query_scope(
        db, payload, x_workspace_id
    )
    extra_kwargs: dict[str, Any] = {}
    if payload.images:
        extra_kwargs["images"] = payload.images
    if effective_workspace_id:
        extra_kwargs["workspace_id"] = effective_workspace_id

    async def event_stream() -> AsyncIterator[str]:
        async for item in stream_answer_question(
            db,
            question=payload.question,
            chat_history=payload.chat_history,
            document_ids=effective_doc_ids,
            **extra_kwargs,
        ):
            yield _format_sse(item["event"], item["data"])

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )


@router.post(
    "/title",
    response_model=ChatTitleResponse,
    summary="Generate a concise topic title for a conversation",
)
async def create_chat_title(payload: ChatTitleRequest) -> ChatTitleResponse:
    """Generate a short topic title from the first conversation turn and documents."""
    title = await generate_chat_title(
        question=payload.question,
        answer=payload.answer,
        filenames=payload.filenames,
    )
    return ChatTitleResponse(title=title)


@router.post(
    "/share",
    response_model=ShareChatResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create a read-only shareable snapshot of a chat conversation",
)
async def create_shared_chat(
    payload: ShareChatRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> ShareChatResponse:
    """Persist an immutable chat snapshot and return its public share ID."""
    share_id = secrets.token_urlsafe(9)
    record = SharedChat(
        id=share_id,
        title=payload.title.strip() or "Shared chat",
        messages=[msg.model_dump(mode="json") for msg in payload.messages],
    )
    db.add(record)
    await db.commit()
    return ShareChatResponse(share_id=share_id)


@router.get(
    "/share/{share_id}",
    response_model=SharedChatRead,
    summary="Fetch a read-only shared chat snapshot by ID",
)
async def get_shared_chat(
    share_id: str,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> SharedChatRead:
    """Return a previously shared chat conversation."""
    record = await db.get(SharedChat, share_id)
    if record is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Shared chat link not found or expired.",
        )
    return SharedChatRead(
        share_id=record.id,
        title=record.title,
        messages=record.messages,  # type: ignore[arg-type]
        created_at=record.created_at,
    )


@router.post(
    "/bots",
    response_model=PersonalizedBotResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create a shareable personalized chatbot bound to uploaded documents",
)
async def create_personalized_bot(
    payload: PersonalizedBotCreateRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
    x_workspace_id: Annotated[str | None, Header(alias="X-Workspace-Id", max_length=64)] = None,
) -> PersonalizedBotResponse:
    """Persist a shareable personalized chatbot configuration for the uploaded documents."""
    workspace_id = _require_workspace_id(x_workspace_id)
    stmt = select(Document).where(
        Document.id.in_(payload.document_ids),
        Document.status == DocumentStatus.INDEXED.value,
        Document.workspace_id == workspace_id,
    )
    result = await db.execute(stmt)
    docs_by_id = {doc.id: doc for doc in result.scalars().all()}
    ordered_docs = [docs_by_id[doc_id] for doc_id in payload.document_ids if doc_id in docs_by_id]
    if not ordered_docs:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No indexed documents found to attach to this chatbot.",
        )

    doc_names = [doc.filename for doc in ordered_docs]
    bot_title = (
        payload.title.strip()[:200]
        if payload.title and payload.title.strip()
        else _humanize_bot_title(doc_names)
    )
    bot_id = secrets.token_urlsafe(9)
    record = PersonalizedBot(
        id=bot_id,
        title=bot_title,
        document_ids=[str(doc.id) for doc in ordered_docs],
        doc_names=doc_names,
    )
    db.add(record)
    await db.commit()
    await db.refresh(record)
    return PersonalizedBotResponse(
        bot_id=record.id,
        title=record.title,
        document_ids=[uuid.UUID(doc_id) for doc_id in record.document_ids],
        doc_names=record.doc_names,
        created_at=record.created_at,
    )


@router.get(
    "/bots/{bot_id}",
    response_model=PersonalizedBotResponse,
    summary="Fetch a shareable personalized chatbot configuration by ID",
)
async def get_personalized_bot(
    bot_id: str,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> PersonalizedBotResponse:
    """Return metadata for a shareable personalized chatbot."""
    record = await db.get(PersonalizedBot, bot_id)
    if record is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Personalized chatbot link not found or expired.",
        )
    return PersonalizedBotResponse(
        bot_id=record.id,
        title=record.title,
        document_ids=[uuid.UUID(doc_id) for doc_id in record.document_ids],
        doc_names=record.doc_names,
        created_at=record.created_at,
    )
