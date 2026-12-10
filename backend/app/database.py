"""Async SQLAlchemy engine, session management, and pgvector initialization."""

from __future__ import annotations

import logging
import os
from collections.abc import AsyncGenerator
from dataclasses import dataclass
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import (
    AsyncConnection,
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import DeclarativeBase
from sqlalchemy.pool import NullPool

from app.config import settings

logger = logging.getLogger(__name__)
_db_initialized = False


def _is_serverless_runtime() -> bool:
    """Detect ephemeral serverless runtimes where persistent pooling leaks connections."""
    return bool(os.getenv("VERCEL") or os.getenv("AWS_LAMBDA_FUNCTION_NAME"))


class Base(DeclarativeBase):
    """Base class for SQLAlchemy ORM models."""


_engine_kwargs: dict[str, Any] = {"echo": settings.db_echo}
if _is_serverless_runtime():
    _engine_kwargs["poolclass"] = NullPool
    _engine_kwargs["connect_args"] = {"statement_cache_size": 0, "timeout": 8}
else:
    _engine_kwargs["pool_pre_ping"] = True
    _engine_kwargs["pool_size"] = settings.db_pool_size
    _engine_kwargs["max_overflow"] = settings.db_max_overflow

engine: AsyncEngine = create_async_engine(settings.sqlalchemy_database_url, **_engine_kwargs)

AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autoflush=False,
)


@dataclass(frozen=True, slots=True)
class DatabaseHealth:
    """Structured database connectivity and pgvector status."""

    connected: bool
    pgvector_enabled: bool
    pgvector_version: str | None = None


async def enable_pgvector(conn: AsyncConnection) -> None:
    """Enable the pgvector extension if it is not already installed."""
    await conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))


async def _ensure_workspace_column(conn: AsyncConnection) -> None:
    """Add workspace_id column/index on existing PostgreSQL deployments if missing."""
    if getattr(getattr(conn, "dialect", None), "name", None) == "postgresql":
        await conn.execute(
            text("ALTER TABLE documents ADD COLUMN IF NOT EXISTS workspace_id VARCHAR(64)")
        )
        await conn.execute(
            text("CREATE INDEX IF NOT EXISTS ix_documents_workspace_id ON documents (workspace_id)")
        )


async def _ensure_hybrid_search_schema(conn: AsyncConnection) -> None:
    """Add generated tsvector column and GIN index on existing PostgreSQL deployments if missing."""
    if getattr(getattr(conn, "dialect", None), "name", None) == "postgresql":
        await conn.execute(
            text(
                "ALTER TABLE document_chunks "
                "ADD COLUMN IF NOT EXISTS search_vector tsvector "
                "GENERATED ALWAYS AS (to_tsvector('english', content)) STORED"
            )
        )
        await conn.execute(
            text(
                "CREATE INDEX IF NOT EXISTS ix_document_chunks_search_vector_gin "
                "ON document_chunks USING gin (search_vector)"
            )
        )


async def init_db(target_engine: AsyncEngine | None = None) -> None:
    """Enable pgvector and create ORM tables if they do not exist."""
    global _db_initialized
    import app.models  # noqa: F401

    db_engine = target_engine or engine
    try:
        async with db_engine.begin() as conn:
            await enable_pgvector(conn)
            await conn.run_sync(Base.metadata.create_all)
            await _ensure_workspace_column(conn)
            await _ensure_hybrid_search_schema(conn)
    except SQLAlchemyError:
        # Managed PostgreSQL roles may have pgvector pre-installed without
        # CREATE EXTENSION privileges; fall back if the extension already exists.
        async with db_engine.connect() as check_conn:
            ext_check = await check_conn.execute(
                text("SELECT 1 FROM pg_extension WHERE extname = 'vector'")
            )
            if ext_check.scalar_one_or_none() is None:
                raise
        async with db_engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
            await _ensure_workspace_column(conn)
            await _ensure_hybrid_search_schema(conn)
    if target_engine is None:
        _db_initialized = True
    logger.info("Initialized pgvector and database schema on %s", settings.masked_database_url)


async def check_db_health(target_engine: AsyncEngine | None = None) -> DatabaseHealth:
    """Check database connectivity and whether the pgvector extension is active."""
    db_engine = target_engine or engine
    try:
        async with db_engine.connect() as conn:
            await conn.execute(text("SELECT 1"))
            result = await conn.execute(
                text("SELECT extversion FROM pg_extension WHERE extname = 'vector'")
            )
            version = result.scalar_one_or_none()
            return DatabaseHealth(
                connected=True,
                pgvector_enabled=version is not None,
                pgvector_version=str(version) if version is not None else None,
            )
    except Exception as exc:  # noqa: BLE001
        logger.warning("Database health check failed (%s: %s)", type(exc).__name__, exc)
        return DatabaseHealth(
            connected=False,
            pgvector_enabled=False,
            pgvector_version=None,
        )


async def close_db(target_engine: AsyncEngine | None = None) -> None:
    """Dispose of database engine connections on shutdown."""
    db_engine = target_engine or engine
    await db_engine.dispose()


def _format_db_init_error(exc: Exception) -> str:
    """Return a clear, credential-free database error diagnostic for HTTP 503 responses."""
    masked = settings.masked_database_url
    raw_msg = str(exc).lower()
    if _is_serverless_runtime() and ("@localhost:" in masked or "@127.0.0.1:" in masked):
        return (
            "No cloud database configured (DATABASE_URL is not set; defaulting to localhost). "
            "Add DATABASE_URL or POSTGRES_URL pointing to Neon/Supabase PostgreSQL with pgvector "
            "in Vercel Environment Variables and redeploy."
        )
    if "extension" in raw_msg and "vector" in raw_msg:
        return (
            f"The pgvector extension is not enabled on {masked}. "
            "Run 'CREATE EXTENSION IF NOT EXISTS vector;' in your Postgres SQL editor."
        )
    return (
        f"Database connection failed ({type(exc).__name__}) for {masked}. "
        "Verify DATABASE_URL / POSTGRES_URL points to a reachable PostgreSQL instance "
        "with pgvector enabled."
    )


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    """Yield an async database session for FastAPI request dependencies."""
    if not _db_initialized:
        try:
            await init_db()
        except (SQLAlchemyError, OSError) as exc:
            logger.warning("Lazy database initialization failed (%s)", type(exc).__name__)
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=_format_db_init_error(exc),
            ) from exc

    async with AsyncSessionLocal() as session:
        yield session
