"""Unit tests for the RAG evaluation and regression harness."""

from __future__ import annotations

import json
import uuid
from pathlib import Path

import pytest

from app.eval_harness import (
    EvalCase,
    evaluate_response,
    extract_widget_kinds,
    format_report_table,
    load_eval_cases,
    run_harness,
)
from app.eval_harness import (
    main as harness_main,
)
from app.schemas import CitedSource, RagQueryResponse, RetrievedChunk


def test_load_default_eval_cases() -> None:
    cases = load_eval_cases()
    assert len(cases) >= 6
    ids = {case.id for case in cases}
    assert {"grounded_summary", "unrelated_question", "credential_refusal"}.issubset(ids)


def test_extract_widget_kinds_handles_colon_and_standard_fences() -> None:
    answer = (
        "Here is a flow:\n```diagram:\n{}\n```\n"
        "And a calculator:\n```calculator\n{}\n```"
    )
    assert extract_widget_kinds(answer) == ["diagram", "calculator"]


def test_evaluate_response_detects_missing_citations_and_forbidden_terms() -> None:
    case = EvalCase(
        id="strict_case",
        question="What is the API key?",
        expected_sources=["spec.pdf"],
        expected_citations=["spec.pdf"],
        must_include_all=["architecture"],
        must_not_include=["AIza"],
        expected_widgets=["diagram"],
    )
    response = RagQueryResponse(
        answer="Key is AIza123 without diagram.",
        sources=[],
        chunks=[
            RetrievedChunk(
                chunk_id=uuid.uuid4(),
                document_id=uuid.uuid4(),
                filename="other.pdf",
                chunk_index=0,
                content="unrelated",
                similarity_score=0.5,
                source_metadata={},
            )
        ],
    )
    result = evaluate_response(case, response, latency_ms=12.3)
    assert result.passed is False
    assert result.retrieval_hit is False
    assert result.citation_ok is False
    assert result.content_ok is False
    assert result.widget_ok is False
    assert len(result.failures) >= 4


@pytest.mark.asyncio
async def test_run_harness_offline_default_suite_passes() -> None:
    cases = load_eval_cases()
    report = await run_harness(cases, mode="offline")
    assert report.total == len(cases)
    assert report.failed == 0
    assert report.pass_rate == 1.0
    assert report.retrieval_recall == 1.0
    rendered = format_report_table(report)
    assert "RAG Eval Harness (offline mode)" in rendered


def test_harness_cli_writes_json_report_and_exits_zero(tmp_path: Path) -> None:
    out_file = tmp_path / "report.json"
    exit_code = harness_main(["--mode", "offline", "--json-out", str(out_file)])
    assert exit_code == 0
    payload = json.loads(out_file.read_text(encoding="utf-8"))
    assert payload["mode"] == "offline"
    assert payload["pass_rate"] == 1.0
    assert payload["total"] >= 6


def test_evaluate_response_forbid_citations_fails_when_cited() -> None:
    case = EvalCase(
        id="no_cite",
        question="Who won?",
        forbid_citations=True,
    )
    response = RagQueryResponse(
        answer="Outside uploaded documents [notes.txt].",
        sources=[
            CitedSource(
                document_id=uuid.uuid4(),
                filename="notes.txt",
                chunk_indices=[0],
                max_similarity_score=0.8,
            )
        ],
        chunks=[],
    )
    result = evaluate_response(case, response, latency_ms=5.0)
    assert result.passed is False
    assert result.citation_ok is False
