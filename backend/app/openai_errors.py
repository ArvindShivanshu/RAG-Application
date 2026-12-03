"""Shared helpers for translating OpenAI SDK errors into safe, actionable messages."""

from __future__ import annotations

import re

import openai

_KEY_PATTERN = re.compile(r"sk-[A-Za-z0-9_-]+")


def _scrub_keys(text: str) -> str:
    """Redact any OpenAI key-like token from error messages before logging or returning."""
    return _KEY_PATTERN.sub("sk-***", text)


def format_openai_error(exc: Exception, *, operation: str) -> tuple[str, int]:
    """Return a sanitized error message and HTTP status code for an OpenAI exception."""
    if isinstance(exc, openai.APIStatusError):
        status_code = exc.status_code if exc.status_code in {400, 401, 403, 404, 429} else 502
        body = exc.body if isinstance(exc.body, dict) else {}
        code = body.get("code") or getattr(exc, "code", None)
        raw_message = body.get("message") or str(exc)
        safe_message = _scrub_keys(str(raw_message)).strip()
        code_suffix = f" ({code})" if code else f" ({type(exc).__name__})"
        return f"{operation} failed{code_suffix}: {safe_message}", status_code

    return f"{operation} failed ({type(exc).__name__}).", 502
