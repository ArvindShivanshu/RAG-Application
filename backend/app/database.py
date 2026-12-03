"""Async SQLAlchemy engine, session management, and pgvector initialization."""

from __future__ import annotations

import logging
from collections.abc import AsyncGenerator
from dataclasses import dataclass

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

from app.config import settings

logger = logging.getLogger(__name__)


class Base(DeclarativeBase):
    """Base class for SQLAlchemy ORM models."""


engine: AsyncEngine = create_async_engine(
    settings.sqlalchemy_database_url,
    echo=settings.db_echo,
    pool_pre_ping=True,
    pool_size=settings.db_pool_size,
    max_overflow=settings.db_max_overflow,
)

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


async def init_db(target_engine: AsyncEngine | None = None) -> None:
    """Enable pgvector and create ORM tables if they do not exist."""
    import app.models  # noqa: F401

    db_engine = target_engine or engine
    async with db_engine.begin() as conn:
        await enable_pgvector(conn)
        await conn.run_sync(Base.metadata.create_all)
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
    except (SQLAlchemyError, OSError) as exc:
        logger.warning("Database health check failed (%s)", type(exc).__name__)
        return DatabaseHealth(
            connected=False,
            pgvector_enabled=False,
            pgvector_version=None,
        )


async def close_db(target_engine: AsyncEngine | None = None) -> None:
    """Dispose of database engine connections on shutdown."""
    db_engine = target_engine or engine
    await db_engine.dispose()


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    """Yield an async database session for FastAPI request dependencies."""
    async with AsyncSessionLocal() as session:
        yield session
