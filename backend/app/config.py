"""Pydantic-based settings management for the RAG backend."""

from __future__ import annotations

import json
import os
from functools import lru_cache
from pathlib import Path
from typing import Annotated, Literal
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from pydantic import AliasChoices, Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict
from sqlalchemy.engine import make_url
from sqlalchemy.exc import ArgumentError

_BACKEND_DIR = Path(__file__).resolve().parents[1]
_PROJECT_ROOT = Path(__file__).resolve().parents[2]

_PLACEHOLDER_API_KEYS = frozenset(
    {
        "",
        "your-openai-api-key-here",
        "sk-your-openai-api-key-here",
        "your-gemini-api-key-here",
        "your-google-api-key-here",
        "changeme",
        "replace-me",
        "placeholder",
    }
)

_POSTGRES_SCHEMES = {
    "postgres",
    "postgresql",
    "postgresql+psycopg",
    "postgresql+psycopg2",
}
_LIBPQ_UNSUPPORTED_ASYNCPG_PARAMS = frozenset(
    {
        "channel_binding",
        "connect_timeout",
        "gssencmode",
        "krbsrvname",
        "options",
        "pgbouncer",
        "service",
        "target_session_attrs",
    }
)


def _normalize_database_url(value: str | SecretStr) -> str:
    """Normalize PostgreSQL connection URLs for SQLAlchemy's asyncpg driver."""
    raw = value.get_secret_value() if isinstance(value, SecretStr) else value
    cleaned = raw.strip()
    if not cleaned:
        raise ValueError("DATABASE_URL must not be empty.")

    parts = urlsplit(cleaned)
    scheme = parts.scheme.lower()
    if scheme in _POSTGRES_SCHEMES:
        scheme = "postgresql+asyncpg"

    if scheme == "postgresql+asyncpg" and parts.query:
        query_items = parse_qsl(parts.query, keep_blank_values=True)
        has_ssl = any(k == "ssl" for k, _ in query_items)
        normalized_query: list[tuple[str, str]] = []
        for key, val in query_items:
            lower_key = key.lower()
            if lower_key == "sslmode":
                if not has_ssl and val:
                    normalized_query.append(("ssl", val))
            elif lower_key not in _LIBPQ_UNSUPPORTED_ASYNCPG_PARAMS:
                normalized_query.append((key, val))
        query = urlencode(normalized_query)
    else:
        query = parts.query

    return urlunsplit((scheme, parts.netloc, parts.path, query, parts.fragment))


class Settings(BaseSettings):
    """Typed application settings loaded from environment variables and `.env`."""

    model_config = SettingsConfigDict(
        env_file=(
            ".env",
            str(_BACKEND_DIR / ".env"),
            str(_PROJECT_ROOT / ".env"),
        ),
        env_file_encoding="utf-8",
        extra="ignore",
        populate_by_name=True,
    )

    app_name: str = Field(default="RAG Backend API", alias="APP_NAME")
    environment: Literal["development", "staging", "production"] = Field(
        default="development",
        alias="ENVIRONMENT",
    )
    log_level: str = Field(default="INFO", alias="LOG_LEVEL")

    database_url: SecretStr = Field(
        default=SecretStr("postgresql+asyncpg://postgres:postgres@localhost:5432/rag_db"),
        validation_alias=AliasChoices(
            "DATABASE_URL",
            "POSTGRES_URL",
            "DATABASE_URL_UNPOOLED",
            "POSTGRES_URL_NON_POOLING",
            "NEON_DATABASE_URL",
            "SUPABASE_POSTGRES_URL",
        ),
    )

    llm_provider: Literal["gemini", "openai"] = Field(
        default="gemini",
        alias="LLM_PROVIDER",
    )
    embedding_dimensions: int = Field(
        default=1536,
        ge=1,
        le=3072,
        validation_alias=AliasChoices("EMBEDDING_DIMENSIONS", "OPENAI_EMBEDDING_DIMENSIONS"),
    )

    gemini_api_key: SecretStr = Field(
        default=SecretStr(""),
        validation_alias=AliasChoices("GEMINI_API_KEY", "GOOGLE_API_KEY"),
    )
    gemini_embedding_model: str = Field(
        default="gemini-embedding-001",
        alias="GEMINI_EMBEDDING_MODEL",
    )
    gemini_chat_model: str = Field(
        default="gemini-3.5-flash-lite",
        alias="GEMINI_CHAT_MODEL",
    )
    gemini_fallback_models: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: [
            "gemini-3.5-flash",
            "gemini-3.8-flash",
            "gemini-3.6-flash",
            "gemini-2.5-flash",
            "gemini-2.5-flash-lite",
        ],
        alias="GEMINI_FALLBACK_MODELS",
    )
    gemini_chat_temperature: float = Field(
        default=0.0,
        ge=0.0,
        le=2.0,
        alias="GEMINI_CHAT_TEMPERATURE",
    )

    openai_api_key: SecretStr = Field(
        default=SecretStr(""),
        alias="OPENAI_API_KEY",
    )
    openai_embedding_model: str = Field(
        default="text-embedding-3-small",
        alias="OPENAI_EMBEDDING_MODEL",
    )
    openai_chat_model: str = Field(
        default="gpt-4o-mini",
        alias="OPENAI_CHAT_MODEL",
    )
    openai_chat_temperature: float = Field(
        default=0.0,
        ge=0.0,
        le=2.0,
        alias="OPENAI_CHAT_TEMPERATURE",
    )
    groq_api_key: SecretStr = Field(
        default=SecretStr(""),
        alias="GROQ_API_KEY",
    )
    groq_chat_model: str = Field(
        default="llama-3.3-70b-versatile",
        alias="GROQ_CHAT_MODEL",
    )

    rag_top_k: int = Field(default=6, ge=1, le=20, alias="RAG_TOP_K")
    rag_hybrid_enabled: bool = Field(default=True, alias="RAG_HYBRID_ENABLED")
    rag_rrf_k: int = Field(default=60, ge=1, le=500, alias="RAG_RRF_K")
    rag_hybrid_candidate_multiplier: int = Field(
        default=3,
        ge=1,
        le=10,
        alias="RAG_HYBRID_CANDIDATE_MULTIPLIER",
    )
    cors_origins: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: ["http://localhost:5173", "http://127.0.0.1:5173"],
        alias="CORS_ORIGINS",
    )

    chunk_size: int = Field(default=1000, ge=100, le=10000, alias="CHUNK_SIZE")
    chunk_overlap: int = Field(default=200, ge=0, le=2000, alias="CHUNK_OVERLAP")
    max_upload_size_mb: int = Field(default=25, ge=1, le=200, alias="MAX_UPLOAD_SIZE_MB")

    db_pool_size: int = Field(default=5, ge=1, le=50, alias="DB_POOL_SIZE")
    db_max_overflow: int = Field(default=10, ge=0, le=100, alias="DB_MAX_OVERFLOW")
    db_echo: bool = Field(default=False, alias="DB_ECHO")

    @field_validator("database_url", mode="before")
    @classmethod
    def _validate_database_url(cls, value: str | SecretStr) -> SecretStr:
        return SecretStr(_normalize_database_url(value))

    @field_validator("log_level", mode="before")
    @classmethod
    def _normalize_log_level(cls, value: str) -> str:
        return value.strip().upper() or "INFO"

    @field_validator("llm_provider", mode="before")
    @classmethod
    def _normalize_provider(cls, value: str) -> str:
        return value.strip().lower()

    @field_validator("cors_origins", "gemini_fallback_models", mode="before")
    @classmethod
    def _parse_list_setting(cls, value: str | list[str]) -> list[str]:
        if isinstance(value, str):
            raw = value.strip()
            if not raw:
                return []
            if raw.startswith("["):
                parsed = json.loads(raw)
                return [str(item).strip() for item in parsed if str(item).strip()]
            return [item.strip() for item in raw.split(",") if item.strip()]
        return [str(item).strip() for item in value if str(item).strip()]

    @field_validator("cors_origins", mode="after")
    @classmethod
    def _append_vercel_origins(cls, origins: list[str]) -> list[str]:
        merged = list(origins)
        for env_key in ("VERCEL_URL", "VERCEL_BRANCH_URL", "VERCEL_PROJECT_PRODUCTION_URL"):
            host = os.getenv(env_key, "").strip().removeprefix("https://").removeprefix("http://")
            if host:
                origin = f"https://{host.rstrip('/')}"
                if origin not in merged:
                    merged.append(origin)
        return merged

    @property
    def openai_embedding_dimensions(self) -> int:
        """Backward-compatible alias for active embedding dimensions."""
        return self.embedding_dimensions

    @property
    def sqlalchemy_database_url(self) -> str:
        """Return the normalized SQLAlchemy async database URL."""
        return self.database_url.get_secret_value()

    @property
    def masked_database_url(self) -> str:
        """Return a password-redacted database URL safe for logging."""
        try:
            return make_url(self.sqlalchemy_database_url).render_as_string(hide_password=True)
        except ArgumentError:
            return "<invalid-database-url>"

    @property
    def gemini_configured(self) -> bool:
        """Return True when a non-placeholder Gemini/Google API key is configured."""
        raw_key = self.gemini_api_key.get_secret_value().strip()
        return raw_key.lower() not in _PLACEHOLDER_API_KEYS

    @property
    def openai_configured(self) -> bool:
        """Return True when a non-placeholder OpenAI API key is configured."""
        raw_key = self.openai_api_key.get_secret_value().strip()
        return raw_key.lower() not in _PLACEHOLDER_API_KEYS

    @property
    def groq_configured(self) -> bool:
        """Return True when a non-placeholder Groq API key is configured."""
        raw_key = self.groq_api_key.get_secret_value().strip()
        return raw_key.lower() not in _PLACEHOLDER_API_KEYS

    @property
    def ai_configured(self) -> bool:
        """Return True when the active LLM provider has an API key configured."""
        if self.llm_provider == "gemini":
            return self.gemini_configured
        return self.openai_configured


@lru_cache
def get_settings() -> Settings:
    """Return a cached Settings instance."""
    return Settings()


settings = get_settings()
