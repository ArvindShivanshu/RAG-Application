"""Backward-compatible wrapper around shared provider error formatting."""

from __future__ import annotations

from app.ai_provider import format_provider_error


def format_openai_error(exc: Exception, *, operation: str) -> tuple[str, int]:
    """Delegate to format_provider_error for OpenAI and Gemini exceptions."""
    return format_provider_error(exc, operation=operation)
