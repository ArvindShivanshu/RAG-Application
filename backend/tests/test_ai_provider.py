"""Unit tests for the shared Gemini / OpenAI provider factory and error formatter."""

from __future__ import annotations

import pytest
from google.genai import errors as genai_errors
from langchain_google_genai import ChatGoogleGenerativeAI, GoogleGenerativeAIEmbeddings
from langchain_google_genai._common import GoogleGenerativeAIError
from langchain_openai import ChatOpenAI, OpenAIEmbeddings

from app import ai_provider
from app.config import Settings


def test_build_gemini_clients(monkeypatch: pytest.MonkeyPatch) -> None:
    cfg = Settings(
        _env_file=None,
        LLM_PROVIDER="gemini",
        GEMINI_API_KEY="AIzaTestGeminiKey123456",
        GEMINI_EMBEDDING_MODEL="gemini-embedding-001",
        GEMINI_CHAT_MODEL="gemini-3.5-flash",
        EMBEDDING_DIMENSIONS=1536,
    )
    monkeypatch.setattr(ai_provider, "settings", cfg)

    embeddings = ai_provider.build_embeddings()
    chat = ai_provider.build_chat_model()

    assert isinstance(embeddings, GoogleGenerativeAIEmbeddings)
    assert embeddings.model == "gemini-embedding-001"
    assert embeddings.output_dimensionality == 1536
    assert isinstance(chat, ChatGoogleGenerativeAI)
    assert chat.model == "gemini-3.5-flash"


def test_build_openai_clients(monkeypatch: pytest.MonkeyPatch) -> None:
    cfg = Settings(
        _env_file=None,
        LLM_PROVIDER="openai",
        OPENAI_API_KEY="sk-test-openai-key-123456",
    )
    monkeypatch.setattr(ai_provider, "settings", cfg)

    embeddings = ai_provider.build_embeddings()
    chat = ai_provider.build_chat_model()

    assert isinstance(embeddings, OpenAIEmbeddings)
    assert embeddings.model == "text-embedding-3-small"
    assert isinstance(chat, ChatOpenAI)
    assert chat.model_name == "gpt-4o-mini"


def test_missing_provider_key_raises_configuration_error(monkeypatch: pytest.MonkeyPatch) -> None:
    cfg = Settings(_env_file=None, LLM_PROVIDER="gemini", GEMINI_API_KEY="")
    monkeypatch.setattr(ai_provider, "settings", cfg)

    with pytest.raises(ai_provider.ProviderConfigurationError, match="GEMINI_API_KEY"):
        ai_provider.build_embeddings()

    with pytest.raises(ai_provider.ProviderConfigurationError, match="GEMINI_API_KEY"):
        ai_provider.build_chat_model()


def test_format_provider_error_handles_gemini_api_error_and_scrubs_keys() -> None:
    cause = genai_errors.ClientError(
        429,
        {
            "error": {
                "code": 429,
                "status": "RESOURCE_EXHAUSTED",
                "message": "Quota exceeded for key AIzaFakeKey987654321.",
            }
        },
        None,
    )
    wrapped = GoogleGenerativeAIError("Error embedding content")
    wrapped.__cause__ = cause

    message, status_code = ai_provider.format_provider_error(
        wrapped,
        operation="Embedding generation",
    )

    assert status_code == 429
    assert "RESOURCE_EXHAUSTED" in message
    assert "AIzaFakeKey987654321" not in message
    assert "AIza***" in message

    aq_cause = genai_errors.ClientError(
        401,
        {
            "error": {
                "code": 401,
                "status": "UNAUTHENTICATED",
                "message": "Bad key AQ.FakeKey123_abc",
            }
        },
        None,
    )
    aq_msg, aq_code = ai_provider.format_provider_error(aq_cause, operation="Chat")
    assert aq_code == 401
    assert "AQ.FakeKey123_abc" not in aq_msg
    assert "AQ.***" in aq_msg


def test_build_chat_candidates_orders_and_deduplicates(monkeypatch: pytest.MonkeyPatch) -> None:
    cfg = Settings(
        _env_file=None,
        LLM_PROVIDER="gemini",
        GEMINI_API_KEY="AIzaTestGeminiKey123456",
        GEMINI_CHAT_MODEL="gemini-3.5-flash-lite",
        GEMINI_FALLBACK_MODELS="gemini-3.5-flash, gemini-3.5-flash-lite, gemini-3.8-flash",
    )
    monkeypatch.setattr(ai_provider, "settings", cfg)

    candidates = ai_provider.build_chat_candidates()

    assert [getattr(c, "model", None) for c in candidates] == [
        "gemini-3.5-flash-lite",
        "gemini-3.5-flash",
        "gemini-3.8-flash",
    ]
