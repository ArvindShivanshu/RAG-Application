"""Shared AI provider factories (Gemini / OpenAI) and sanitized error translation."""

from __future__ import annotations

import re

import openai
from google.genai import errors as genai_errors
from langchain_core.embeddings import Embeddings
from langchain_core.language_models.chat_models import BaseChatModel
from langchain_google_genai import ChatGoogleGenerativeAI, GoogleGenerativeAIEmbeddings
from langchain_openai import ChatOpenAI, OpenAIEmbeddings

from app.config import settings

_KEY_PATTERN = re.compile(r"(sk-|gsk_|AIza|AQ\.)[A-Za-z0-9_-]+")
_TRANSIENT_STATUS_CODES = frozenset({404, 429, 503, 504})
_FIXED_SAMPLING_GEMINI_MODELS = frozenset(
    {
        "gemini-3.5-flash-lite",
        "gemini-3.6-flash",
        "gemini-3.8-flash",
    }
)


class ProviderConfigurationError(Exception):
    """Raised when the active AI provider is missing required API credentials."""


def _scrub_keys(text: str) -> str:
    """Redact any OpenAI or Google API key tokens from error strings."""
    return _KEY_PATTERN.sub(r"\1***", text)


def format_provider_error(exc: Exception, *, operation: str) -> tuple[str, int]:
    """Return a sanitized error message and HTTP status code for Gemini or OpenAI errors."""
    if isinstance(exc, openai.APIStatusError):
        status_code = exc.status_code if exc.status_code in {400, 401, 403, 404, 429} else 502
        body = exc.body if isinstance(exc.body, dict) else {}
        code = body.get("code") or getattr(exc, "code", None)
        raw_message = body.get("message") or str(exc)
        safe_message = _scrub_keys(str(raw_message)).strip()
        code_suffix = f" ({code})" if code else f" ({type(exc).__name__})"
        return f"{operation} failed{code_suffix}: {safe_message}", status_code

    cause = exc if isinstance(exc, genai_errors.APIError) else getattr(exc, "__cause__", None)
    if isinstance(cause, genai_errors.APIError):
        raw_code = getattr(cause, "code", None)
        status_code = (
            raw_code if raw_code in {400, 401, 403, 404, 429, 503, 504} else 502
        )
        raw_status = getattr(cause, "status", None)
        raw_message = getattr(cause, "message", None) or str(cause)
        safe_message = _scrub_keys(str(raw_message)).strip()
        suffix = f" ({raw_status})" if raw_status else f" ({type(cause).__name__})"
        return f"{operation} failed{suffix}: {safe_message}", status_code

    safe_detail = _scrub_keys(str(exc)).strip()
    if safe_detail:
        return f"{operation} failed ({type(exc).__name__}): {safe_detail}", 502
    return f"{operation} failed ({type(exc).__name__}).", 502


def is_retryable_fallback_error(exc: Exception) -> bool:
    """Return True when a provider error warrants trying a fallback chat model."""
    _, status_code = format_provider_error(exc, operation="Chat generation")
    return status_code in _TRANSIENT_STATUS_CODES


def build_embeddings() -> Embeddings:
    """Construct the active embeddings client (Google Gemini or OpenAI)."""
    if settings.llm_provider == "gemini":
        if not settings.gemini_configured:
            raise ProviderConfigurationError(
                "GEMINI_API_KEY (or GOOGLE_API_KEY) is not configured. "
                "Add a Google AI Studio key in `.env` before ingesting or querying."
            )
        return GoogleGenerativeAIEmbeddings(
            model=settings.gemini_embedding_model,
            api_key=settings.gemini_api_key.get_secret_value(),
            output_dimensionality=settings.embedding_dimensions,
        )

    if not settings.openai_configured:
        raise ProviderConfigurationError(
            "OPENAI_API_KEY is not configured. Set a valid key in `.env` before using OpenAI."
        )
    return OpenAIEmbeddings(
        model=settings.openai_embedding_model,
        api_key=settings.openai_api_key.get_secret_value(),
    )


def build_chat_model(model_name: str | None = None) -> BaseChatModel:
    """Construct a configured chat model client for the active AI provider."""
    if settings.llm_provider == "gemini":
        if not settings.gemini_configured:
            raise ProviderConfigurationError(
                "GEMINI_API_KEY (or GOOGLE_API_KEY) is not configured. "
                "Add a Google AI Studio key in `.env` before querying."
            )
        selected_model = (model_name or settings.gemini_chat_model).strip()
        temperature = (
            None
            if selected_model in _FIXED_SAMPLING_GEMINI_MODELS
            else settings.gemini_chat_temperature
        )
        return ChatGoogleGenerativeAI(
            model=selected_model,
            temperature=temperature,
            api_key=settings.gemini_api_key.get_secret_value(),
            retries=2,
            request_timeout=20,
        )

    if not settings.openai_configured:
        raise ProviderConfigurationError(
            "OPENAI_API_KEY is not configured. Set a valid key in `.env` before querying."
        )
    return ChatOpenAI(
        model=(model_name or settings.openai_chat_model).strip(),
        temperature=settings.openai_chat_temperature,
        api_key=settings.openai_api_key.get_secret_value(),
    )


def _build_backup_provider_models() -> list[BaseChatModel]:
    """Build cross-provider backup chat clients (OpenAI / Groq) when configured."""
    backups: list[BaseChatModel] = []
    if settings.llm_provider != "openai" and settings.openai_configured:
        backups.append(
            ChatOpenAI(
                model=settings.openai_chat_model.strip(),
                temperature=settings.openai_chat_temperature,
                api_key=settings.openai_api_key.get_secret_value(),
            )
        )
    if settings.groq_configured:
        backups.append(
            ChatOpenAI(
                model=settings.groq_chat_model.strip(),
                temperature=0.0,
                api_key=settings.groq_api_key.get_secret_value(),
                base_url="https://api.groq.com/openai/v1",
            )
        )
    return backups


def build_chat_candidates() -> list[BaseChatModel]:
    """Return ordered primary + fallback chat model clients for resilient generation."""
    if settings.llm_provider != "gemini":
        candidates: list[BaseChatModel] = [build_chat_model()]
        candidates.extend(_build_backup_provider_models())
        return candidates

    ordered_names: list[str] = []
    for name in [settings.gemini_chat_model, *settings.gemini_fallback_models]:
        cleaned = name.strip()
        if cleaned and cleaned not in ordered_names:
            ordered_names.append(cleaned)
    candidates = [build_chat_model(name) for name in ordered_names]
    candidates.extend(_build_backup_provider_models())
    return candidates
