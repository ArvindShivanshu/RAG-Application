"""Unit tests for Pydantic settings management."""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from app.config import Settings


def test_database_url_normalization_and_sslmode() -> None:
    settings = Settings(
        DATABASE_URL="postgres://raguser:supersecret@db.example.com:5432/rag_db?sslmode=require",
        OPENAI_API_KEY="sk-test-value-not-real",
    )

    assert (
        settings.sqlalchemy_database_url
        == "postgresql+asyncpg://raguser:supersecret@db.example.com:5432/rag_db?ssl=require"
    )
    assert "supersecret" not in settings.masked_database_url
    assert "***" in settings.masked_database_url
    assert settings.openai_configured is True
    assert "sk-test-value-not-real" not in repr(settings)

    neon_settings = Settings(
        _env_file=None,
        POSTGRES_URL=(
            "postgresql://user:pass@ep-cool.neon.tech/neondb"
            "?sslmode=require&channel_binding=require"
        ),
    )
    assert (
        neon_settings.sqlalchemy_database_url
        == "postgresql+asyncpg://user:pass@ep-cool.neon.tech/neondb?ssl=require"
    )


def test_empty_database_url_rejected() -> None:
    with pytest.raises(ValidationError):
        Settings(DATABASE_URL="   ")


@pytest.mark.parametrize(
    "placeholder",
    ["", "   ", "your-openai-api-key-here", "sk-your-openai-api-key-here", "changeme"],
)
def test_openai_placeholder_detected_as_unconfigured(placeholder: str) -> None:
    settings = Settings(OPENAI_API_KEY=placeholder)
    assert settings.openai_configured is False


def test_cors_origins_parses_comma_and_json_strings() -> None:
    csv_settings = Settings(CORS_ORIGINS="http://localhost:5173, https://app.example.com")
    assert csv_settings.cors_origins == ["http://localhost:5173", "https://app.example.com"]

    json_settings = Settings(CORS_ORIGINS='["http://localhost:5173"]')
    assert json_settings.cors_origins == ["http://localhost:5173"]


def test_gemini_settings_aliases_and_provider_flags() -> None:
    gemini = Settings(
        _env_file=None,
        LLM_PROVIDER="gemini",
        GEMINI_API_KEY="AIzaTestKey1234567890",
    )
    assert gemini.llm_provider == "gemini"
    assert gemini.gemini_configured is True
    assert gemini.ai_configured is True
    assert "AIzaTestKey1234567890" not in repr(gemini)

    google_alias = Settings(_env_file=None, GOOGLE_API_KEY="AIzaAliasKey123456")
    assert google_alias.gemini_configured is True

    placeholder_gemini = Settings(
        _env_file=None,
        LLM_PROVIDER="gemini",
        GEMINI_API_KEY="your-gemini-api-key-here",
    )
    assert placeholder_gemini.gemini_configured is False
    assert placeholder_gemini.ai_configured is False
