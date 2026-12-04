"""Tests for the FastAPI application lifespan and root health-check endpoint."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app import main
from app.database import DatabaseHealth


def test_root_health_check_healthy(monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[str] = []

    async def fake_init_db() -> None:
        calls.append("init")

    async def fake_close_db() -> None:
        calls.append("close")

    async def fake_check_db_health() -> DatabaseHealth:
        return DatabaseHealth(connected=True, pgvector_enabled=True, pgvector_version="0.8.0")

    monkeypatch.setattr(main, "init_db", fake_init_db)
    monkeypatch.setattr(main, "close_db", fake_close_db)
    monkeypatch.setattr(main, "check_db_health", fake_check_db_health)

    with TestClient(main.app) as client:
        response = client.get("/", headers={"Origin": "http://localhost:5173"})
        api_health = client.get("/api/health")

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://localhost:5173"
    assert api_health.status_code == 200
    assert response.json() == {
        "status": "ok",
        "service": main.settings.app_name,
        "environment": main.settings.environment,
        "database": "connected",
        "pgvector_enabled": True,
        "pgvector_version": "0.8.0",
        "llm_provider": main.settings.llm_provider,
        "ai_configured": main.settings.ai_configured,
        "gemini_configured": main.settings.gemini_configured,
        "openai_configured": main.settings.openai_configured,
    }
    assert calls == ["init", "close"]


def test_root_health_check_degraded_when_db_unavailable(monkeypatch: pytest.MonkeyPatch) -> None:
    async def fake_init_db() -> None:
        return None

    async def fake_close_db() -> None:
        return None

    async def fake_check_db_health() -> DatabaseHealth:
        return DatabaseHealth(connected=False, pgvector_enabled=False, pgvector_version=None)

    monkeypatch.setattr(main, "init_db", fake_init_db)
    monkeypatch.setattr(main, "close_db", fake_close_db)
    monkeypatch.setattr(main, "check_db_health", fake_check_db_health)

    with TestClient(main.app) as client:
        response = client.get("/")

    assert response.status_code == 503
    body = response.json()
    assert body["status"] == "degraded"
    assert body["database"] == "unavailable"
    assert body["pgvector_enabled"] is False


def test_lifespan_survives_db_startup_failure_and_reports_degraded(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from sqlalchemy.exc import OperationalError

    async def failing_init_db() -> None:
        raise OperationalError("CREATE EXTENSION", {}, Exception("connection refused"))

    async def fake_close_db() -> None:
        return None

    async def fake_check_db_health() -> DatabaseHealth:
        return DatabaseHealth(connected=False, pgvector_enabled=False, pgvector_version=None)

    monkeypatch.setattr(main, "init_db", failing_init_db)
    monkeypatch.setattr(main, "close_db", fake_close_db)
    monkeypatch.setattr(main, "check_db_health", fake_check_db_health)

    with TestClient(main.app) as client:
        response = client.get("/api/health")

    assert response.status_code == 503
    assert response.json()["database"] == "unavailable"
