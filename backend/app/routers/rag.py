"""FastAPI router for RAG retrieval and answer generation endpoints."""

from __future__ import annotations

import json
from collections.abc import AsyncIterator
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Header, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.rag_service import (
    RagError,
    answer_question,
    generate_chat_title,
    stream_answer_question,
)
from app.schemas import ChatTitleRequest, ChatTitleResponse, RagQueryRequest, RagQueryResponse

router = APIRouter(prefix="/api/rag", tags=["rag"])


def _format_sse(event: str, data: dict[str, Any]) -> str:
    """Serialize a named Server-Sent Event payload."""
    return f"event: {event}\ndata: {json.dumps(data)}\n\n"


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
        workspace_id = x_workspace_id.strip() if x_workspace_id and x_workspace_id.strip() else None
        extra_kwargs: dict[str, Any] = {}
        if payload.images:
            extra_kwargs["images"] = payload.images
        if workspace_id:
            extra_kwargs["workspace_id"] = workspace_id
        return await answer_question(
            db,
            question=payload.question,
            chat_history=payload.chat_history,
            document_ids=payload.document_ids,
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

    workspace_id = x_workspace_id.strip() if x_workspace_id and x_workspace_id.strip() else None
    extra_kwargs: dict[str, Any] = {}
    if payload.images:
        extra_kwargs["images"] = payload.images
    if workspace_id:
        extra_kwargs["workspace_id"] = workspace_id

    async def event_stream() -> AsyncIterator[str]:
        async for item in stream_answer_question(
            db,
            question=payload.question,
            chat_history=payload.chat_history,
            document_ids=payload.document_ids,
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
