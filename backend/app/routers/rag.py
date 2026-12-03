"""FastAPI router for RAG retrieval and answer generation endpoints."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.rag_service import RagError, answer_question
from app.schemas import RagQueryRequest, RagQueryResponse

router = APIRouter(prefix="/api/rag", tags=["rag"])


@router.post(
    "/query",
    response_model=RagQueryResponse,
    summary="Ask a question grounded in uploaded documents",
)
async def query_rag(
    payload: RagQueryRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> RagQueryResponse:
    """Embed the question, retrieve top-4 pgvector chunks, and generate a cited answer."""
    try:
        return await answer_question(
            db,
            question=payload.question,
            chat_history=payload.chat_history,
        )
    except RagError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
