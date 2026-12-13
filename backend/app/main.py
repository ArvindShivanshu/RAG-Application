"""FastAPI application entry point and root health-check endpoint."""

from __future__ import annotations

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.config import settings
from app.database import check_db_health, close_db, init_db
from app.routers.ingestion import router as ingestion_router
from app.routers.rag import router as rag_router

logging.basicConfig(
    level=getattr(logging, settings.log_level, logging.INFO),
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
)
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """Run startup database initialization (pgvector) and clean shutdown."""
    logger.info("Starting %s (%s)", settings.app_name, settings.environment)
    try:
        await init_db()
    except Exception as exc:  # noqa: BLE001
        logger.warning(
            "Startup database initialization deferred (%s: %s) for %s",
            type(exc).__name__,
            exc,
            settings.masked_database_url,
        )
    try:
        yield
    finally:
        await close_db()
        logger.info("Shut down %s", settings.app_name)


app = FastAPI(
    title=settings.app_name,
    version="0.1.0",
    description="Dockerized FastAPI + PostgreSQL/pgvector backend for a RAG application.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["*"],
)

app.include_router(ingestion_router)
app.include_router(rag_router)


@app.get("/", tags=["health"])
@app.get("/api/health", tags=["health"])
async def root_health_check() -> JSONResponse:
    """Return service health, PostgreSQL connectivity, and pgvector extension status."""
    db_health = await check_db_health()
    is_healthy = db_health.connected and db_health.pgvector_enabled

    payload: dict[str, Any] = {
        "status": "ok" if is_healthy else "degraded",
        "service": settings.app_name,
        "database": "connected" if db_health.connected else "unavailable",
        "pgvector_enabled": db_health.pgvector_enabled,
    }
    if settings.environment != "production":
        payload.update(
            {
                "environment": settings.environment,
                "pgvector_version": db_health.pgvector_version,
                "llm_provider": settings.llm_provider,
                "ai_configured": settings.ai_configured,
                "gemini_configured": settings.gemini_configured,
                "openai_configured": settings.openai_configured,
            }
        )
    status_code = status.HTTP_200_OK if is_healthy else status.HTTP_503_SERVICE_UNAVAILABLE
    return JSONResponse(status_code=status_code, content=payload)
