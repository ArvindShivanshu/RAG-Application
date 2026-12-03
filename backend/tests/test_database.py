"""Unit tests for async SQLAlchemy database initialization and health checks."""

from __future__ import annotations

from contextlib import asynccontextmanager
from typing import Any

from sqlalchemy.exc import OperationalError

from app.database import DatabaseHealth, check_db_health, close_db, init_db


class _FakeResult:
    def __init__(self, value: Any) -> None:
        self._value = value

    def scalar_one_or_none(self) -> Any:
        return self._value


class _FakeConnection:
    def __init__(self, extension_version: str | None = "0.8.0") -> None:
        self.executed_sql: list[str] = []
        self.sync_calls: list[str] = []
        self._extension_version = extension_version

    async def execute(self, statement: Any) -> _FakeResult:
        sql = str(statement)
        self.executed_sql.append(sql)
        if "pg_extension" in sql:
            return _FakeResult(self._extension_version)
        return _FakeResult(1)

    async def run_sync(self, fn: Any, *args: Any, **kwargs: Any) -> None:
        self.sync_calls.append(getattr(fn, "__name__", str(fn)))


class _FakeEngine:
    def __init__(
        self,
        *,
        extension_version: str | None = "0.8.0",
        fail_on_connect: bool = False,
    ) -> None:
        self.connection = _FakeConnection(extension_version=extension_version)
        self.fail_on_connect = fail_on_connect
        self.disposed = False

    @asynccontextmanager
    async def begin(self) -> Any:
        if self.fail_on_connect:
            raise OperationalError("SELECT 1", {}, Exception("connection refused"))
        yield self.connection

    @asynccontextmanager
    async def connect(self) -> Any:
        if self.fail_on_connect:
            raise OperationalError("SELECT 1", {}, Exception("connection refused"))
        yield self.connection

    async def dispose(self) -> None:
        self.disposed = True


async def test_init_db_enables_pgvector() -> None:
    fake_engine = _FakeEngine()

    await init_db(fake_engine)  # type: ignore[arg-type]

    assert fake_engine.connection.executed_sql == ["CREATE EXTENSION IF NOT EXISTS vector"]
    assert fake_engine.connection.sync_calls == ["create_all"]


async def test_check_db_health_connected_with_pgvector() -> None:
    fake_engine = _FakeEngine(extension_version="0.8.0")

    health = await check_db_health(fake_engine)  # type: ignore[arg-type]

    assert health == DatabaseHealth(
        connected=True,
        pgvector_enabled=True,
        pgvector_version="0.8.0",
    )


async def test_check_db_health_missing_pgvector() -> None:
    fake_engine = _FakeEngine(extension_version=None)

    health = await check_db_health(fake_engine)  # type: ignore[arg-type]

    assert health == DatabaseHealth(
        connected=True,
        pgvector_enabled=False,
        pgvector_version=None,
    )


async def test_check_db_health_handles_connection_failure() -> None:
    fake_engine = _FakeEngine(fail_on_connect=True)

    health = await check_db_health(fake_engine)  # type: ignore[arg-type]

    assert health == DatabaseHealth(
        connected=False,
        pgvector_enabled=False,
        pgvector_version=None,
    )


async def test_close_db_disposes_engine() -> None:
    fake_engine = _FakeEngine()

    await close_db(fake_engine)  # type: ignore[arg-type]

    assert fake_engine.disposed is True
