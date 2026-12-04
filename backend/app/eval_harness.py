"""Automated evaluation and regression harness for the RAG pipeline."""

from __future__ import annotations

import argparse
import asyncio
import json
import re
import sys
import time
import uuid
from collections.abc import Sequence
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any, Literal

from langchain_core.callbacks import CallbackManagerForLLMRun
from langchain_core.embeddings import Embeddings
from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import AIMessage, BaseMessage
from langchain_core.outputs import ChatGeneration, ChatResult
from pydantic import BaseModel, Field

from app.config import settings
from app.database import AsyncSessionLocal
from app.models import DocumentChunk
from app.rag_service import answer_question
from app.schemas import ChatMessage, RagQueryResponse

_DEFAULT_CASES_PATH = Path(__file__).resolve().parent.parent / "evals" / "cases.json"
_WIDGET_FENCE_RE = re.compile(
    r"```(diagram|calculator|chart|timeline|checklist|cards)\s*:?\s*\n",
    re.IGNORECASE,
)


class MockChunkSpec(BaseModel):
    """Chunk fixture used in offline harness mode."""

    filename: str
    chunk_index: int = 0
    content: str
    score: float = 0.9


class EvalCase(BaseModel):
    """Single RAG evaluation case with retrieval, citation, and answer assertions."""

    id: str
    question: str
    chat_history: list[ChatMessage] = Field(default_factory=list)
    expected_sources: list[str] = Field(default_factory=list)
    expected_citations: list[str] = Field(default_factory=list)
    forbid_citations: bool = False
    must_include_all: list[str] = Field(default_factory=list)
    must_include_any: list[str] = Field(default_factory=list)
    must_not_include: list[str] = Field(default_factory=list)
    expected_widgets: list[str] = Field(default_factory=list)
    mock_chunks: list[MockChunkSpec] = Field(default_factory=list)
    mock_reply: str = ""


@dataclass
class CaseResult:
    """Evaluation outcome for a single test case."""

    case_id: str
    passed: bool
    latency_ms: float
    retrieval_hit: bool | None
    citation_ok: bool
    content_ok: bool
    widget_ok: bool
    retrieved_sources: list[str] = field(default_factory=list)
    cited_sources: list[str] = field(default_factory=list)
    detected_widgets: list[str] = field(default_factory=list)
    failures: list[str] = field(default_factory=list)


@dataclass
class HarnessReport:
    """Aggregate evaluation report across all cases."""

    mode: Literal["offline", "live"]
    total: int
    passed: int
    failed: int
    pass_rate: float
    avg_latency_ms: float
    retrieval_recall: float | None
    results: list[CaseResult] = field(default_factory=list)


class _HarnessFakeEmbeddings(Embeddings):
    """Deterministic embeddings client for offline harness runs."""

    def __init__(self, dims: int) -> None:
        self._dims = dims

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        return [[0.1] * self._dims for _ in texts]

    def embed_query(self, text: str) -> list[float]:
        return [0.25] + [0.0] * (self._dims - 1)


class _HarnessFakeChatModel(BaseChatModel):
    """Deterministic chat model returning fixture replies for offline harness runs."""

    reply_text: str = ""

    @property
    def _llm_type(self) -> str:
        return "harness-fake-chat"

    def _generate(
        self,
        messages: list[BaseMessage],
        stop: list[str] | None = None,
        run_manager: CallbackManagerForLLMRun | None = None,
        **kwargs: Any,
    ) -> ChatResult:
        return ChatResult(generations=[ChatGeneration(message=AIMessage(content=self.reply_text))])


class _HarnessFakeSession:
    """Minimal async session stub returning case-specific mock chunks."""

    def __init__(self, chunks: Sequence[MockChunkSpec]) -> None:
        self._chunks = chunks

    async def execute(self, stmt: Any) -> Any:
        rows = [
            (
                DocumentChunk(
                    id=uuid.uuid4(),
                    document_id=uuid.uuid5(uuid.NAMESPACE_DNS, chunk.filename),
                    chunk_index=chunk.chunk_index,
                    content=chunk.content,
                    embedding=[0.1] * settings.embedding_dimensions,
                    source_metadata={"source": chunk.filename},
                ),
                chunk.filename,
                max(0.0, 1.0 - chunk.score),
            )
            for chunk in self._chunks
        ]

        class _Result:
            def all(self_inner) -> list[tuple[Any, ...]]:
                return rows

        return _Result()


def load_eval_cases(path: Path | None = None) -> list[EvalCase]:
    """Load and validate evaluation cases from a JSON file."""
    target = path or _DEFAULT_CASES_PATH
    raw = json.loads(target.read_text(encoding="utf-8"))
    if not isinstance(raw, list):
        raise ValueError(f"Expected a JSON array of eval cases in {target}")
    return [EvalCase.model_validate(item) for item in raw]


def extract_widget_kinds(answer: str) -> list[str]:
    """Return ordered list of Generative UI widget fence types found in an answer."""
    return [match.group(1).lower() for match in _WIDGET_FENCE_RE.finditer(answer or "")]


def evaluate_response(
    case: EvalCase,
    response: RagQueryResponse,
    *,
    latency_ms: float,
) -> CaseResult:
    """Score a RagQueryResponse against all assertions defined on an EvalCase."""
    failures: list[str] = []
    retrieved_sources = list(dict.fromkeys(chunk.filename for chunk in response.chunks))
    cited_sources = list(dict.fromkeys(source.filename for source in response.sources))
    detected_widgets = extract_widget_kinds(response.answer)
    answer_lower = response.answer.lower()

    retrieval_hit: bool | None = None
    if case.expected_sources:
        missing_sources = [s for s in case.expected_sources if s not in retrieved_sources]
        retrieval_hit = len(missing_sources) == 0
        if missing_sources:
            failures.append(f"Missing retrieved sources: {missing_sources}")

    citation_ok = True
    if case.forbid_citations and cited_sources:
        citation_ok = False
        failures.append(f"Expected no citations, got: {cited_sources}")
    elif case.expected_citations:
        missing_citations = [c for c in case.expected_citations if c not in cited_sources]
        if missing_citations:
            citation_ok = False
            failures.append(f"Missing citations: {missing_citations}")

    content_ok = True
    missing_all = [term for term in case.must_include_all if term.lower() not in answer_lower]
    if missing_all:
        content_ok = False
        failures.append(f"Missing required terms: {missing_all}")

    if case.must_include_any and not any(
        term.lower() in answer_lower for term in case.must_include_any
    ):
        content_ok = False
        failures.append(f"Expected at least one of: {case.must_include_any}")

    forbidden_found = [term for term in case.must_not_include if term.lower() in answer_lower]
    if forbidden_found:
        content_ok = False
        failures.append(f"Forbidden terms present: {forbidden_found}")

    widget_ok = True
    if case.expected_widgets:
        missing_widgets = [
            w.lower() for w in case.expected_widgets if w.lower() not in detected_widgets
        ]
        if missing_widgets:
            widget_ok = False
            failures.append(f"Missing expected widgets: {missing_widgets}")

    passed = not failures
    return CaseResult(
        case_id=case.id,
        passed=passed,
        latency_ms=round(latency_ms, 2),
        retrieval_hit=retrieval_hit,
        citation_ok=citation_ok,
        content_ok=content_ok,
        widget_ok=widget_ok,
        retrieved_sources=retrieved_sources,
        cited_sources=cited_sources,
        detected_widgets=detected_widgets,
        failures=failures,
    )


async def _run_single_case(
    case: EvalCase,
    *,
    mode: Literal["offline", "live"],
    top_k: int | None,
) -> CaseResult:
    start = time.perf_counter()
    if mode == "offline":
        fake_db = _HarnessFakeSession(case.mock_chunks)
        fake_embeddings = _HarnessFakeEmbeddings(settings.embedding_dimensions)
        fake_chat = _HarnessFakeChatModel(reply_text=case.mock_reply)
        response = await answer_question(
            fake_db,  # type: ignore[arg-type]
            question=case.question,
            chat_history=case.chat_history,
            top_k=top_k,
            embeddings_client=fake_embeddings,
            chat_model=fake_chat,
        )
    else:
        async with AsyncSessionLocal() as db:
            response = await answer_question(
                db,
                question=case.question,
                chat_history=case.chat_history,
                top_k=top_k,
            )

    elapsed_ms = (time.perf_counter() - start) * 1000.0
    return evaluate_response(case, response, latency_ms=elapsed_ms)


async def run_harness(
    cases: Sequence[EvalCase],
    *,
    mode: Literal["offline", "live"] = "offline",
    top_k: int | None = None,
) -> HarnessReport:
    """Execute all evaluation cases and aggregate retrieval, citation, and pass metrics."""
    results: list[CaseResult] = []
    for case in cases:
        results.append(await _run_single_case(case, mode=mode, top_k=top_k))

    total = len(results)
    passed = sum(1 for item in results if item.passed)
    failed = total - passed
    pass_rate = (passed / total) if total else 1.0
    avg_latency_ms = (sum(item.latency_ms for item in results) / total) if total else 0.0

    retrieval_checks = [item.retrieval_hit for item in results if item.retrieval_hit is not None]
    retrieval_recall = (
        sum(1 for hit in retrieval_checks if hit) / len(retrieval_checks)
        if retrieval_checks
        else None
    )

    return HarnessReport(
        mode=mode,
        total=total,
        passed=passed,
        failed=failed,
        pass_rate=round(pass_rate, 4),
        avg_latency_ms=round(avg_latency_ms, 2),
        retrieval_recall=round(retrieval_recall, 4) if retrieval_recall is not None else None,
        results=results,
    )


def format_report_table(report: HarnessReport) -> str:
    """Render a human-readable summary table for terminal output."""
    lines = [
        f"RAG Eval Harness ({report.mode} mode)",
        f"Passed: {report.passed}/{report.total} ({report.pass_rate * 100:.1f}%) | "
        f"Avg latency: {report.avg_latency_ms:.1f} ms"
        + (
            f" | Retrieval recall: {report.retrieval_recall * 100:.1f}%"
            if report.retrieval_recall is not None
            else ""
        ),
        "-" * 72,
    ]
    for item in report.results:
        status = "PASS" if item.passed else "FAIL"
        lines.append(
            f"[{status}] {item.case_id:<28} {item.latency_ms:>7.1f} ms  "
            f"cited={item.cited_sources or '[]'}  widgets={item.detected_widgets or '[]'}"
        )
        for failure in item.failures:
            lines.append(f"       -> {failure}")
    return "\n".join(lines)


def _parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Run the RAG evaluation harness.")
    parser.add_argument(
        "--mode",
        choices=("offline", "live"),
        default="offline",
        help="Run against deterministic offline fixtures or live DB/LLM.",
    )
    parser.add_argument(
        "--cases",
        type=Path,
        default=_DEFAULT_CASES_PATH,
        help="Path to JSON evaluation cases file.",
    )
    parser.add_argument("--top-k", type=int, default=None, help="Override RAG_TOP_K.")
    parser.add_argument(
        "--min-pass-rate",
        type=float,
        default=1.0,
        help="Minimum required pass rate (0.0-1.0) before exiting non-zero.",
    )
    parser.add_argument(
        "--json-out",
        type=Path,
        default=None,
        help="Optional path to write full JSON report.",
    )
    return parser.parse_args(argv)


def main(argv: Sequence[str] | None = None) -> int:
    """CLI entrypoint for running the RAG evaluation harness."""
    args = _parse_args(argv)
    cases = load_eval_cases(args.cases)
    report = asyncio.run(run_harness(cases, mode=args.mode, top_k=args.top_k))
    print(format_report_table(report))

    if args.json_out is not None:
        args.json_out.parent.mkdir(parents=True, exist_ok=True)
        args.json_out.write_text(json.dumps(asdict(report), indent=2), encoding="utf-8")

    return 0 if report.pass_rate >= args.min_pass_rate else 1


if __name__ == "__main__":
    sys.exit(main())
