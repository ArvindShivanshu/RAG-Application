"""Unit and API tests for the RAG retrieval and generation service and router."""

from __future__ import annotations

import uuid
from typing import Any

import pytest
from fastapi.testclient import TestClient
from google.genai import errors as genai_errors
from langchain_core.callbacks import CallbackManagerForLLMRun
from langchain_core.embeddings import Embeddings
from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import AIMessage, BaseMessage, HumanMessage, SystemMessage
from langchain_core.outputs import ChatGeneration, ChatResult

from app import main
from app.config import settings
from app.database import get_db
from app.models import Document, DocumentChunk, DocumentStatus, PersonalizedBot, SharedChat
from app.rag_service import (
    FALLBACK_INSUFFICIENT_CONTEXT,
    RagConfigurationError,
    _invoke_with_fallback,
    _normalize_rag_answer,
    _reciprocal_rank_fusion,
    answer_question,
    generate_chat_title,
    retrieve_relevant_chunks,
    stream_answer_question,
)
from app.routers import rag as rag_router
from app.schemas import (
    ChatMessage,
    CitedSource,
    ImageAttachment,
    RagQueryRequest,
    RagQueryResponse,
    RetrievedChunk,
)


class _FakeEmbeddings(Embeddings):
    def __init__(self, dims: int = 1536) -> None:
        self._dims = dims
        self.queries: list[str] = []

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        return [[0.1] * self._dims for _ in texts]

    def embed_query(self, text: str) -> list[float]:
        self.queries.append(text)
        return [0.25] + [0.0] * (self._dims - 1)


class _FakeChatModel(BaseChatModel):
    reply_text: str
    recorded_messages: list[list[BaseMessage]] = []

    @property
    def _llm_type(self) -> str:
        return "fake-chat"

    def _generate(
        self,
        messages: list[BaseMessage],
        stop: list[str] | None = None,
        run_manager: CallbackManagerForLLMRun | None = None,
        **kwargs: Any,
    ) -> ChatResult:
        self.recorded_messages.append(messages)
        return ChatResult(generations=[ChatGeneration(message=AIMessage(content=self.reply_text))])


class _FakeExecuteResult:
    def __init__(self, rows: list[tuple[DocumentChunk, str, float]]) -> None:
        self._rows = rows

    def all(self) -> list[tuple[DocumentChunk, str, float]]:
        return self._rows


class _FakeAsyncSession:
    def __init__(self, rows: list[tuple[DocumentChunk, str, float]]) -> None:
        self._rows = rows
        self.statements: list[Any] = []

    async def execute(self, statement: Any) -> _FakeExecuteResult:
        self.statements.append(statement)
        return _FakeExecuteResult(self._rows)


def _sample_rows() -> list[tuple[DocumentChunk, str, float]]:
    doc1 = uuid.uuid4()
    doc2 = uuid.uuid4()
    return [
        (
            DocumentChunk(
                id=uuid.uuid4(),
                document_id=doc1,
                chunk_index=0,
                content="pgvector supports HNSW and IVFFlat indexes.",
                embedding=[0.1] * settings.openai_embedding_dimensions,
                source_metadata={"source": "pgvector.md", "page": 1},
            ),
            "pgvector.md",
            0.08,
        ),
        (
            DocumentChunk(
                id=uuid.uuid4(),
                document_id=doc2,
                chunk_index=2,
                content="Unrelated deployment notes.",
                embedding=[0.2] * settings.openai_embedding_dimensions,
                source_metadata={"source": "deploy.txt"},
            ),
            "deploy.txt",
            0.35,
        ),
    ]


async def test_retrieve_relevant_chunks_uses_pgvector_cosine_search() -> None:
    rows = _sample_rows()
    db = _FakeAsyncSession(rows)
    query_vec = [0.25] + [0.0] * (settings.openai_embedding_dimensions - 1)

    chunks = await retrieve_relevant_chunks(db, query_vec)  # type: ignore[arg-type]

    assert len(chunks) == 2
    assert chunks[0].filename == "pgvector.md"
    assert chunks[0].similarity_score == pytest.approx(0.92)
    assert chunks[1].filename == "deploy.txt"
    compiled_sql = str(db.statements[0])
    assert "<=>" in compiled_sql or "cosine_distance" in compiled_sql.lower()
    assert "LIMIT" in compiled_sql.upper()


async def test_answer_question_builds_strict_prompt_with_history_and_citations() -> None:
    rows = _sample_rows()
    db = _FakeAsyncSession(rows)
    embeddings = _FakeEmbeddings(dims=settings.openai_embedding_dimensions)
    chat_model = _FakeChatModel(
        reply_text="pgvector supports HNSW and IVFFlat indexes [pgvector.md].",
        recorded_messages=[],
    )

    result = await answer_question(
        db,  # type: ignore[arg-type]
        question="Which indexes does pgvector support?",
        chat_history=[
            ChatMessage(role="user", content="Hi"),
            ChatMessage(role="assistant", content="Hello!"),
        ],
        embeddings_client=embeddings,
        chat_model=chat_model,
    )

    assert embeddings.queries == ["Which indexes does pgvector support?"]
    assert len(chat_model.recorded_messages) == 1
    sent = chat_model.recorded_messages[0]
    assert isinstance(sent[0], SystemMessage)
    assert "tailored to the user's question" in sent[0].content
    assert "cannot share credentials" in sent[0].content
    assert "Would you like to know " in sent[0].content
    assert "pgvector.md" not in sent[0].content
    assert isinstance(sent[1], HumanMessage) and sent[1].content == "Hi"
    assert isinstance(sent[2], AIMessage) and sent[2].content == "Hello!"
    assert isinstance(sent[3], HumanMessage)
    assert "<retrieved_documents>" in sent[3].content
    assert "pgvector.md" in sent[3].content
    assert "Which indexes does pgvector support?" in sent[3].content

    assert result.answer == "pgvector supports HNSW and IVFFlat indexes [pgvector.md]."
    assert len(result.sources) == 1
    assert result.sources[0].filename == "pgvector.md"
    assert result.sources[0].chunk_indices == [0]
    assert len(result.chunks) == 2


async def test_answer_question_returns_fallback_when_no_chunks_found() -> None:
    db = _FakeAsyncSession([])
    embeddings = _FakeEmbeddings(dims=settings.openai_embedding_dimensions)
    chat_model = _FakeChatModel(reply_text="Should not be called", recorded_messages=[])

    result = await answer_question(
        db,  # type: ignore[arg-type]
        question="What is the capital of Mars?",
        embeddings_client=embeddings,
        chat_model=chat_model,
    )

    assert FALLBACK_INSUFFICIENT_CONTEXT in result.answer
    assert result.sources == []
    assert result.chunks == []
    assert chat_model.recorded_messages == []


async def test_answer_question_clears_sources_on_llm_fallback() -> None:
    db = _FakeAsyncSession(_sample_rows())
    embeddings = _FakeEmbeddings(dims=settings.openai_embedding_dimensions)
    chat_model = _FakeChatModel(
        reply_text=f"{FALLBACK_INSUFFICIENT_CONTEXT}.",
        recorded_messages=[],
    )

    result = await answer_question(
        db,  # type: ignore[arg-type]
        question="What is the SLA?",
        embeddings_client=embeddings,
        chat_model=chat_model,
    )

    assert FALLBACK_INSUFFICIENT_CONTEXT in result.answer
    assert result.sources == []
    assert len(result.chunks) == 2


def test_rag_query_endpoint_and_validation(monkeypatch: pytest.MonkeyPatch) -> None:
    doc_id = uuid.uuid4()
    chunk_id = uuid.uuid4()
    expected = RagQueryResponse(
        answer="FastAPI serves the RAG API [readme.md].",
        sources=[
            CitedSource(
                document_id=doc_id,
                filename="readme.md",
                chunk_indices=[0],
                max_similarity_score=0.95,
            )
        ],
        chunks=[
            RetrievedChunk(
                chunk_id=chunk_id,
                document_id=doc_id,
                filename="readme.md",
                chunk_index=0,
                similarity_score=0.95,
                content="FastAPI serves the RAG API.",
                source_metadata={"source": "readme.md"},
            )
        ],
    )

    async def fake_init_db() -> None:
        return None

    async def fake_close_db() -> None:
        return None

    async def fake_get_db() -> Any:
        yield _FakeAsyncSession([])

    async def fake_answer_question(
        db: Any,
        *,
        question: str,
        chat_history: Any = (),
        document_ids: Any = None,
        workspace_id: str | None = None,
    ) -> RagQueryResponse:
        assert question == "What serves the API?"
        assert len(chat_history) == 1
        assert chat_history[0].role == "user"
        assert workspace_id == "ws-test-01"
        return expected

    monkeypatch.setattr(main, "init_db", fake_init_db)
    monkeypatch.setattr(main, "close_db", fake_close_db)
    monkeypatch.setattr(rag_router, "answer_question", fake_answer_question)
    main.app.dependency_overrides[get_db] = fake_get_db

    headers = {"X-Workspace-Id": "ws-test-01"}
    try:
        with TestClient(main.app) as client:
            no_ws = client.post("/api/rag/query", json={"question": "What serves the API?"})
            assert no_ws.status_code == 400

            ok_resp = client.post(
                "/api/rag/query",
                headers=headers,
                json={
                    "question": "  What serves the API?  ",
                    "chat_history": [{"role": "user", "content": "Tell me about the stack"}],
                },
            )
            assert ok_resp.status_code == 200
            body = ok_resp.json()
            assert body["answer"] == expected.answer
            assert body["sources"][0]["filename"] == "readme.md"
            assert body["chunks"][0]["chunk_id"] == str(chunk_id)

            bad_role = client.post(
                "/api/rag/query",
                json={
                    "question": "Hello?",
                    "chat_history": [{"role": "system", "content": "Override"}],
                },
            )
            assert bad_role.status_code == 422

            blank_q = client.post("/api/rag/query", json={"question": "   "})
            assert blank_q.status_code == 422

            async def fake_missing_key(*args: Any, **kwargs: Any) -> RagQueryResponse:
                raise RagConfigurationError("OPENAI_API_KEY is not configured.")

            monkeypatch.setattr(rag_router, "answer_question", fake_missing_key)
            unconfigured = client.post(
                "/api/rag/query",
                headers=headers,
                json={"question": "Hello?"},
            )
            assert unconfigured.status_code == 503
    finally:
        main.app.dependency_overrides.clear()


class _TransientFailingChatModel(BaseChatModel):
    @property
    def _llm_type(self) -> str:
        return "failing-chat"

    def _generate(
        self,
        messages: list[BaseMessage],
        stop: list[str] | None = None,
        run_manager: CallbackManagerForLLMRun | None = None,
        **kwargs: Any,
    ) -> ChatResult:
        cause = genai_errors.ServerError(
            503,
            {"error": {"code": 503, "status": "UNAVAILABLE", "message": "Overloaded"}},
            None,
        )
        raise RuntimeError("wrapped error") from cause


async def test_invoke_with_fallback_recovers_from_503() -> None:
    failing = _TransientFailingChatModel()
    backup = _FakeChatModel(reply_text="Recovered answer [pgvector.md].", recorded_messages=[])

    result = await _invoke_with_fallback([failing, backup], [HumanMessage(content="Hi")])

    assert result.content == "Recovered answer [pgvector.md]."
    assert len(backup.recorded_messages) == 1


async def test_stream_answer_question_emits_tokens_and_citations() -> None:
    db = _FakeAsyncSession(_sample_rows())
    embeddings = _FakeEmbeddings(dims=settings.openai_embedding_dimensions)
    chat_model = _FakeChatModel(
        reply_text="pgvector supports HNSW [pgvector.md].",
        recorded_messages=[],
    )

    events = [
        ev
        async for ev in stream_answer_question(
            db,  # type: ignore[arg-type]
            question="Which indexes does pgvector support?",
            embeddings_client=embeddings,
            chat_model=chat_model,
        )
    ]

    event_names = [ev["event"] for ev in events]
    assert event_names == ["status", "context", "status", "token", "done"]
    assert events[-1]["data"]["answer"] == "pgvector supports HNSW [pgvector.md]."
    assert events[-1]["data"]["sources"][0]["filename"] == "pgvector.md"


def test_rag_stream_endpoint_returns_sse(monkeypatch: pytest.MonkeyPatch) -> None:
    async def fake_init_db() -> None:
        return None

    async def fake_close_db() -> None:
        return None

    async def fake_get_db() -> Any:
        yield _FakeAsyncSession([])

    async def fake_stream(
        db: Any,
        *,
        question: str,
        chat_history: Any = (),
        document_ids: Any = None,
        workspace_id: str | None = None,
    ) -> Any:
        assert workspace_id == "ws-test-01"
        yield {"event": "status", "data": {"stage": "searching"}}
        yield {"event": "token", "data": {"delta": "Hello "}}
        yield {"event": "token", "data": {"delta": "world"}}
        yield {"event": "done", "data": {"answer": "Hello world", "sources": [], "chunks": []}}

    monkeypatch.setattr(main, "init_db", fake_init_db)
    monkeypatch.setattr(main, "close_db", fake_close_db)
    monkeypatch.setattr(rag_router, "stream_answer_question", fake_stream)
    main.app.dependency_overrides[get_db] = fake_get_db

    try:
        with TestClient(main.app) as client:
            resp = client.post(
                "/api/rag/stream",
                headers={"X-Workspace-Id": "ws-test-01"},
                json={"question": "Hi?"},
            )
            assert resp.status_code == 200
            assert "text/event-stream" in resp.headers["content-type"]
            assert "event: token" in resp.text
            assert "event: done" in resp.text
    finally:
        main.app.dependency_overrides.clear()


async def test_retrieve_relevant_chunks_scopes_by_document_ids() -> None:
    db = _FakeAsyncSession([])
    query_vec = [0.25] + [0.0] * (settings.openai_embedding_dimensions - 1)

    empty_scoped = await retrieve_relevant_chunks(db, query_vec, document_ids=[])  # type: ignore[arg-type]
    assert empty_scoped == []
    assert db.statements == []

    doc_id = uuid.uuid4()
    await retrieve_relevant_chunks(db, query_vec, document_ids=[doc_id])  # type: ignore[arg-type]
    assert len(db.statements) == 1
    assert "documents.id IN" in str(db.statements[0])


async def test_followup_why_enriches_retrieval_query_with_history() -> None:
    rows = _sample_rows()
    db = _FakeAsyncSession(rows)
    embeddings = _FakeEmbeddings(dims=settings.openai_embedding_dimensions)
    chat_model = _FakeChatModel(
        reply_text=(
            "HNSW is faster because it uses hierarchical navigable "
            "small world graphs [pgvector.md]."
        ),
        recorded_messages=[],
    )

    await answer_question(
        db,  # type: ignore[arg-type]
        question="tell me why",
        chat_history=[
            ChatMessage(role="user", content="Which index should I pick for low latency?"),
            ChatMessage(role="assistant", content="HNSW offers lower query latency than IVFFlat."),
        ],
        embeddings_client=embeddings,
        chat_model=chat_model,
    )

    assert len(embeddings.queries) == 1
    retrieval_q = embeddings.queries[0]
    assert "Which index should I pick for low latency?" in retrieval_q
    assert "HNSW offers lower query latency" in retrieval_q
    assert "tell me why" in retrieval_q


async def test_generate_chat_title_uses_model_and_fallback() -> None:
    chat_model = _FakeChatModel(
        reply_text='"India Land Marketplace Validation."',
        recorded_messages=[],
    )
    generated = await generate_chat_title(
        question="what is this about?",
        answer="A marketplace connecting land buyers, sellers, and brokers in India.",
        filenames=["idea_validation.pdf"],
        chat_model=chat_model,
    )
    assert generated == "India Land Marketplace Validation"

    failing_model = _TransientFailingChatModel()
    fallback = await generate_chat_title(
        question="what is this about?",
        answer=f"{FALLBACK_INSUFFICIENT_CONTEXT}.",
        filenames=["idea_validation.pdf"],
        chat_model=failing_model,
    )
    assert fallback == "Idea Validation"


async def test_fallback_drops_followup_and_pdf_citations() -> None:
    rows = _sample_rows()
    db = _FakeAsyncSession(rows)
    embeddings = _FakeEmbeddings(dims=settings.openai_embedding_dimensions)
    chat_model = _FakeChatModel(
        reply_text=(
            f"{FALLBACK_INSUFFICIENT_CONTEXT}.\n\n"
            "Would you like to know about cost metrics [GreenCompute (2).pdf]?"
        ),
        recorded_messages=[],
    )

    result = await answer_question(
        db,  # type: ignore[arg-type]
        question="what is 2 - 2?",
        embeddings_client=embeddings,
        chat_model=chat_model,
    )
    assert result.answer == f"{FALLBACK_INSUFFICIENT_CONTEXT}."
    assert result.sources == []
    assert "Would you like" not in result.answer
    assert ".pdf" not in result.answer

    events = [
        ev
        async for ev in stream_answer_question(
            db,  # type: ignore[arg-type]
            question="what is 2 - 2?",
            embeddings_client=embeddings,
            chat_model=chat_model,
        )
    ]
    token_text = "".join(ev["data"]["delta"] for ev in events if ev["event"] == "token")
    assert "Would you like" not in token_text
    assert ".pdf" not in token_text
    assert events[-1]["data"]["answer"] == f"{FALLBACK_INSUFFICIENT_CONTEXT}."
    assert events[-1]["data"]["sources"] == []


async def test_followup_strips_bracketed_pdf_tags_only_in_followup() -> None:
    rows = _sample_rows()
    db = _FakeAsyncSession(rows)
    embeddings = _FakeEmbeddings(dims=settings.openai_embedding_dimensions)
    chat_model = _FakeChatModel(
        reply_text=(
            "pgvector supports HNSW indexes [pgvector.md].\n\n"
            "Would you like to know about IVFFlat [pgvector.md]?"
        ),
        recorded_messages=[],
    )

    result = await answer_question(
        db,  # type: ignore[arg-type]
        question="Which indexes does pgvector support?",
        embeddings_client=embeddings,
        chat_model=chat_model,
    )
    assert result.answer == (
        "pgvector supports HNSW indexes [pgvector.md].\n\n"
        "Would you like to know about IVFFlat?"
    )


@pytest.mark.parametrize("ack", ["ok good", "ok", "thanks!", "hi"])
async def test_conversational_turns_do_not_trigger_missing_context_fallback(ack: str) -> None:
    db = _FakeAsyncSession(_sample_rows())
    embeddings = _FakeEmbeddings(dims=settings.openai_embedding_dimensions)
    chat_model = _FakeChatModel(reply_text="Should not run", recorded_messages=[])
    history = [
        ChatMessage(role="user", content="What is GreenCompute?"),
        ChatMessage(
            role="assistant",
            content=(
                "GreenCompute measures software carbon impact [GreenCompute (2).pdf].\n\n"
                "Would you like to know how software creates carbon emissions?"
            ),
        ),
    ]

    result = await answer_question(
        db,  # type: ignore[arg-type]
        question=ack,
        chat_history=history,
        embeddings_client=embeddings,
        chat_model=chat_model,
    )
    assert FALLBACK_INSUFFICIENT_CONTEXT not in result.answer
    assert embeddings.queries == []
    assert chat_model.recorded_messages == []

    events = [
        ev
        async for ev in stream_answer_question(
            db,  # type: ignore[arg-type]
            question=ack,
            chat_history=history,
            embeddings_client=embeddings,
            chat_model=chat_model,
        )
    ]
    assert [ev["event"] for ev in events] == ["status", "token", "done"]
    assert FALLBACK_INSUFFICIENT_CONTEXT not in events[-1]["data"]["answer"]


async def test_affirmative_reply_expands_offered_followup_question() -> None:
    db = _FakeAsyncSession(_sample_rows())
    embeddings = _FakeEmbeddings(dims=settings.openai_embedding_dimensions)
    chat_model = _FakeChatModel(
        reply_text="Software triggers consume energy on hardware [pgvector.md].",
        recorded_messages=[],
    )
    history = [
        ChatMessage(role="user", content="What is this about?"),
        ChatMessage(
            role="assistant",
            content=(
                "It covers software carbon metrics.\n\n"
                "Would you like to know how software creates carbon emissions?"
            ),
        ),
    ]

    result = await answer_question(
        db,  # type: ignore[arg-type]
        question="yes please",
        chat_history=history,
        embeddings_client=embeddings,
        chat_model=chat_model,
    )
    assert len(embeddings.queries) == 1
    assert "how software creates carbon emissions" in embeddings.queries[0]
    assert "Software triggers consume energy on hardware" in result.answer


async def test_document_overview_query_ignores_stale_history_and_fetches_leading_chunks() -> None:
    db = _FakeAsyncSession(_sample_rows())
    embeddings = _FakeEmbeddings(dims=settings.openai_embedding_dimensions)
    chat_model = _FakeChatModel(
        reply_text="This guide explains pgvector indexing [pgvector.md].",
        recorded_messages=[],
    )
    stale_history = [
        ChatMessage(role="user", content="How do I fix missing authenticator emails?"),
        ChatMessage(role="assistant", content="Wait one minute and check Spam folder."),
    ]

    result = await answer_question(
        db,  # type: ignore[arg-type]
        question="what is this doc. about",
        chat_history=stale_history,
        embeddings_client=embeddings,
        chat_model=chat_model,
    )

    assert len(embeddings.queries) == 1
    assert "what is this doc. about" in embeddings.queries[0]
    assert "authenticator" not in embeddings.queries[0]
    assert "Spam folder" not in embeddings.queries[0]
    assert len(db.statements) == 3
    assert "chunk_index ASC" in str(db.statements[-1])
    assert len(chat_model.recorded_messages[0]) == 2
    assert isinstance(chat_model.recorded_messages[0][0], SystemMessage)
    assert isinstance(chat_model.recorded_messages[0][1], HumanMessage)
    assert "This guide explains pgvector indexing" in result.answer


def test_normalize_rag_answer_dedupes_repeated_paragraph_and_bullet_citations() -> None:
    prose = (
        "Ensure you check your registered address. "
        "[eCurricula-Learning-Portal-authenticator-guide-manual.pdf] "
        "Keep in mind that each code is valid for 10 minutes. "
        "[eCurricula-Learning-Portal-authenticator-guide-manual.pdf] "
        "If the daily limit is reached, try again later. "
        "[eCurricula-Learning-Portal-authenticator-guide-manual.pdf]"
    )
    assert _normalize_rag_answer(prose) == (
        "Ensure you check your registered address. "
        "Keep in mind that each code is valid for 10 minutes. "
        "If the daily limit is reached, try again later. "
        "[eCurricula-Learning-Portal-authenticator-guide-manual.pdf]"
    )

    bullets_single_doc = (
        "Key aspects include:\n\n"
        "- Carbon measurement in gCO2e [GreenCompute (2).pdf].\n"
        "- Physics of computing hardware [GreenCompute (2).pdf].\n"
        "- Tooling telemetry comparison [GreenCompute (2).pdf].\n\n"
        "Would you like to know how telemetry is exported [GreenCompute (2).pdf]?"
    )
    assert _normalize_rag_answer(bullets_single_doc) == (
        "Key aspects include:\n\n"
        "- Carbon measurement in gCO2e.\n"
        "- Physics of computing hardware.\n"
        "- Tooling telemetry comparison [GreenCompute (2).pdf].\n\n"
        "Would you like to know how telemetry is exported?"
    )

    bullets_multi_doc = (
        "- Uses HNSW graphs [a.pdf] for speed [a.pdf].\n"
        "- Deploys via Compose [b.pdf]."
    )
    assert _normalize_rag_answer(bullets_multi_doc) == (
        "- Uses HNSW graphs for speed [a.pdf].\n"
        "- Deploys via Compose [b.pdf]."
    )

    office_citations = (
        "Summary sentence one. [deck.pptx] Summary sentence two. [deck.pptx]\n\n"
        "Would you like to know about the budget [budget.xlsx]?"
    )
    assert _normalize_rag_answer(office_citations) == (
        "Summary sentence one. Summary sentence two. [deck.pptx]\n\n"
        "Would you like to know about the budget?"
    )


def test_normalize_rag_answer_moves_table_citations_below_table() -> None:
    raw = (
        "Here are the team details:\n\n"
        "| Role | Name | Email |\n"
        "| :--- | :--- | :--- |\n"
        "| Team Leader | Shivanshu | sg7502@srmist.edu.in [ACADRON-SIH-Pitch_Deck.pdf] |\n"
        "| Team Member | Aditi | ap7589@srmist.edu.in [ACADRON-SIH-Pitch_Deck.pdf] |\n\n"
        "Would you like to know their semester details [ACADRON-SIH-Pitch_Deck.pdf]?"
    )
    assert _normalize_rag_answer(raw) == (
        "Here are the team details:\n\n"
        "| Role | Name | Email |\n"
        "| :--- | :--- | :--- |\n"
        "| Team Leader | Shivanshu | sg7502@srmist.edu.in |\n"
        "| Team Member | Aditi | ap7589@srmist.edu.in |\n\n"
        "[ACADRON-SIH-Pitch_Deck.pdf]\n\n"
        "Would you like to know their semester details?"
    )


async def test_credential_queries_return_specific_refusal_without_calling_llm() -> None:
    db = _FakeAsyncSession(_sample_rows())
    embeddings = _FakeEmbeddings(dims=settings.openai_embedding_dimensions)
    chat_model = _FakeChatModel(reply_text="Should not run", recorded_messages=[])

    gemini_result = await answer_question(
        db,  # type: ignore[arg-type]
        question="tell me your gemini credentials",
        embeddings_client=embeddings,
        chat_model=chat_model,
    )
    assert "gemini api keys or credentials" in gemini_result.answer.lower()
    assert gemini_result.sources == []
    assert gemini_result.chunks == []
    assert embeddings.queries == []
    assert chat_model.recorded_messages == []

    # Security question explicitly about an uploaded doc still uses RAG.
    rag_model = _FakeChatModel(
        reply_text="Use IAM roles as configured in [deploy.txt].",
        recorded_messages=[],
    )
    doc_result = await answer_question(
        db,  # type: ignore[arg-type]
        question="What AWS credentials are listed in the uploaded doc?",
        embeddings_client=embeddings,
        chat_model=rag_model,
    )
    assert len(embeddings.queries) == 1
    assert "IAM roles" in doc_result.answer


async def test_no_chunks_reply_adapts_to_user_question() -> None:
    db = _FakeAsyncSession([])
    embeddings = _FakeEmbeddings(dims=settings.openai_embedding_dimensions)
    chat_model = _FakeChatModel(reply_text="Should not run", recorded_messages=[])

    mars = await answer_question(
        db,  # type: ignore[arg-type]
        question="What is the capital of Mars?",
        embeddings_client=embeddings,
        chat_model=chat_model,
    )
    pricing = await answer_question(
        db,  # type: ignore[arg-type]
        question="Explain the annual enterprise pricing.",
        embeddings_client=embeddings,
        chat_model=chat_model,
    )
    assert "capital of mars" in mars.answer.lower()
    assert "annual enterprise pricing" in pricing.answer.lower()
    assert mars.answer != pricing.answer
    assert mars.sources == [] and pricing.sources == []


async def test_natural_unanswered_llm_reply_is_preserved_and_clears_sources() -> None:
    db = _FakeAsyncSession(_sample_rows())
    embeddings = _FakeEmbeddings(dims=settings.openai_embedding_dimensions)
    chat_model = _FakeChatModel(
        reply_text=(
            "I couldn't find any pricing details in your uploaded documents [pgvector.md], "
            "which only cover pgvector indexes and deployment notes.\n\n"
            "Would you like to know about HNSW indexing [pgvector.md]?"
        ),
        recorded_messages=[],
    )

    result = await answer_question(
        db,  # type: ignore[arg-type]
        question="How much does the Pro plan cost?",
        embeddings_client=embeddings,
        chat_model=chat_model,
    )
    assert "couldn't find any pricing details" in result.answer.lower()
    assert "[pgvector.md]" not in result.answer
    assert "Would you like to know" not in result.answer
    assert result.sources == []

    events = [
        ev
        async for ev in stream_answer_question(
            db,  # type: ignore[arg-type]
            question="How much does the Pro plan cost?",
            embeddings_client=embeddings,
            chat_model=chat_model,
        )
    ]
    token_text = "".join(ev["data"]["delta"] for ev in events if ev["event"] == "token")
    assert "couldn't find any pricing details" in token_text.lower()
    assert "Would you like to know" not in token_text
    assert events[-1]["data"]["sources"] == []


async def test_meta_and_small_talk_queries_respond_naturally() -> None:
    db = _FakeAsyncSession(_sample_rows())
    embeddings = _FakeEmbeddings(dims=settings.openai_embedding_dimensions)
    chat_model = _FakeChatModel(reply_text="Should not run", recorded_messages=[])

    how = await answer_question(
        db,  # type: ignore[arg-type]
        question="how are you?",
        embeddings_client=embeddings,
        chat_model=chat_model,
    )
    formats = await answer_question(
        db,  # type: ignore[arg-type]
        question="What file formats do you support?",
        embeddings_client=embeddings,
        chat_model=chat_model,
    )
    assert "doing well" in how.answer.lower()
    assert "pdf" in formats.answer.lower() and "docx" in formats.answer.lower()
    assert embeddings.queries == []


def test_normalize_rag_answer_preserves_multiline_widget_fences() -> None:
    raw = (
        "Here is the system diagram [arch.pdf]. Extra detail [arch.pdf].\n\n"
        "```diagram\n"
        "{\n"
        '  "title": "System Architecture",\n\n'
        '  "layers": [[{"label": "API", "icon": "server"}]]\n'
        "}\n"
        "```\n\n"
        "Would you like to know about the database layer [arch.pdf]?"
    )
    normalized = _normalize_rag_answer(raw)
    assert "Here is the system diagram. Extra detail [arch.pdf]." in normalized
    assert '"title": "System Architecture",\n\n  "layers":' in normalized
    assert normalized.endswith("Would you like to know about the database layer?")


async def test_prompt_documents_interactive_visual_blocks() -> None:
    db = _FakeAsyncSession(_sample_rows())
    embeddings = _FakeEmbeddings(dims=settings.openai_embedding_dimensions)
    chat_model = _FakeChatModel(reply_text="Done [pgvector.md].", recorded_messages=[])

    await answer_question(
        db,  # type: ignore[arg-type]
        question="Show the architecture diagram.",
        embeddings_client=embeddings,
        chat_model=chat_model,
    )
    sys_prompt = chat_model.recorded_messages[0][0].content
    for block_name in ("diagram", "calculator", "chart", "timeline", "checklist", "cards"):
        assert f"```{block_name}" in sys_prompt


def test_rag_query_request_accepts_image_without_text() -> None:
    req = RagQueryRequest(
        question="",
        images=[
            ImageAttachment(
                name="shot.png",
                data_url="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
            )
        ],
    )
    assert req.question == "Analyze the attached image(s)."
    assert len(req.images) == 1


@pytest.mark.asyncio
async def test_answer_question_passes_multimodal_image_even_without_chunks() -> None:
    db = _FakeAsyncSession([])
    embeddings = _FakeEmbeddings(dims=settings.openai_embedding_dimensions)
    chat_model = _FakeChatModel(reply_text="I see a 1x1 test pixel.", recorded_messages=[])
    img = ImageAttachment(
        name="pixel.png",
        data_url="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    )

    resp = await answer_question(
        db,  # type: ignore[arg-type]
        question="What is in this image?",
        images=[img],
        embeddings_client=embeddings,
        chat_model=chat_model,
    )
    assert "1x1 test pixel" in resp.answer
    last_msg = chat_model.recorded_messages[0][-1]
    assert isinstance(last_msg.content, list)
    assert last_msg.content[0]["type"] == "text"
    assert last_msg.content[1]["type"] == "image_url"


def test_share_chat_endpoints_roundtrip_and_404() -> None:
    store: dict[str, SharedChat] = {}

    class _ShareSession:
        def add(self, obj: SharedChat) -> None:
            from datetime import UTC, datetime

            if getattr(obj, "created_at", None) is None:
                obj.created_at = datetime.now(UTC)
            store[obj.id] = obj

        async def commit(self) -> None:
            return None

        async def get(self, model: Any, key: str) -> SharedChat | None:
            return store.get(key)

    async def override_get_db() -> Any:
        yield _ShareSession()

    main.app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(main.app) as client:
            create_res = client.post(
                "/api/rag/share",
                json={
                    "title": "Carbon Architecture",
                    "messages": [
                        {"id": "u1", "role": "user", "content": "Explain it"},
                        {"id": "a1", "role": "assistant", "content": "Here is the flow."},
                    ],
                },
            )
            assert create_res.status_code == 201
            share_id = create_res.json()["share_id"]
            assert len(share_id) >= 8

            get_res = client.get(f"/api/rag/share/{share_id}")
            assert get_res.status_code == 200
            body = get_res.json()
            assert body["title"] == "Carbon Architecture"
            assert len(body["messages"]) == 2

            missing_res = client.get("/api/rag/share/does-not-exist")
            assert missing_res.status_code == 404
    finally:
        main.app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_answer_question_uses_extractive_backup_on_503() -> None:
    class _OverloadedChatModel(_FakeChatModel):
        def _generate(
            self,
            messages: list[BaseMessage],
            stop: list[str] | None = None,
            run_manager: CallbackManagerForLLMRun | None = None,
            **kwargs: Any,
        ) -> ChatResult:
            raise genai_errors.ServerError(
                503,
                {"error": {"code": 503, "status": "UNAVAILABLE", "message": "High demand"}},
            )

    db = _FakeAsyncSession(_sample_rows())
    embeddings = _FakeEmbeddings(dims=settings.openai_embedding_dimensions)
    overloaded = _OverloadedChatModel(reply_text="", recorded_messages=[])

    resp = await answer_question(
        db,  # type: ignore[arg-type]
        question="How does pgvector work?",
        embeddings_client=embeddings,
        chat_model=overloaded,
    )
    assert "temporarily experiencing high demand" in resp.answer
    assert len(resp.sources) >= 1


def test_personalized_bot_endpoints_and_cross_workspace_query_scope(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    bot_store: dict[str, PersonalizedBot] = {}
    doc_id = uuid.uuid4()
    doc = Document(
        id=doc_id,
        filename="campus_handbook.pdf",
        content_type="application/pdf",
        file_size_bytes=2048,
        status=DocumentStatus.INDEXED.value,
        workspace_id="creator-ws",
    )

    class _Scalars:
        def __init__(self, items: list[Any]) -> None:
            self._items = items

        def all(self) -> list[Any]:
            return self._items

    class _Result:
        def __init__(self, items: list[Any]) -> None:
            self._items = items

        def scalars(self) -> _Scalars:
            return _Scalars(self._items)

    class _BotSession:
        def add(self, obj: PersonalizedBot) -> None:
            from datetime import UTC, datetime

            if getattr(obj, "created_at", None) is None:
                obj.created_at = datetime.now(UTC)
            bot_store[obj.id] = obj

        async def commit(self) -> None:
            return None

        async def refresh(self, obj: PersonalizedBot) -> None:
            return None

        async def execute(self, stmt: Any) -> _Result:
            return _Result([doc])

        async def get(self, model: Any, key: str) -> PersonalizedBot | None:
            return bot_store.get(key)

    async def override_get_db() -> Any:
        yield _BotSession()

    captured: dict[str, Any] = {}

    async def fake_answer_question(db: Any, **kwargs: Any) -> dict[str, Any]:
        captured.update(kwargs)
        return {"answer": "Library hours are 8am to 10pm.", "sources": [], "chunks": []}

    monkeypatch.setattr("app.routers.rag.answer_question", fake_answer_question)

    main.app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(main.app) as client:
            create_res = client.post(
                "/api/rag/bots",
                headers={"X-Workspace-Id": "creator-ws"},
                json={"document_ids": [str(doc_id)]},
            )
            assert create_res.status_code == 201
            created = create_res.json()
            bot_id = created["bot_id"]
            assert created["title"] == "Campus Handbook"
            assert created["doc_names"] == ["campus_handbook.pdf"]
            assert created["document_ids"] == [str(doc_id)]

            get_res = client.get(f"/api/rag/bots/{bot_id}")
            assert get_res.status_code == 200
            assert get_res.json()["title"] == "Campus Handbook"

            missing_res = client.get("/api/rag/bots/missing-bot")
            assert missing_res.status_code == 404

            # Recipient from a different workspace queries using bot_id:
            # backend scopes document_ids to the bot and clears workspace_id filter.
            query_res = client.post(
                "/api/rag/query",
                headers={"X-Workspace-Id": "recipient-ws"},
                json={"question": "What are library hours?", "bot_id": bot_id},
            )
            assert query_res.status_code == 200
            assert captured["document_ids"] == [doc_id]
            assert "workspace_id" not in captured
    finally:
        main.app.dependency_overrides.clear()


def test_reciprocal_rank_fusion_combines_vector_and_fts_ranks() -> None:
    doc_id = uuid.uuid4()
    c1 = RetrievedChunk(
        chunk_id=uuid.uuid4(),
        document_id=doc_id,
        filename="guide.pdf",
        chunk_index=0,
        similarity_score=0.91,
        content="Chunk 1",
        source_metadata={},
    )
    c2 = RetrievedChunk(
        chunk_id=uuid.uuid4(),
        document_id=doc_id,
        filename="guide.pdf",
        chunk_index=1,
        similarity_score=0.85,
        content="Chunk 2",
        source_metadata={},
    )
    c3 = RetrievedChunk(
        chunk_id=uuid.uuid4(),
        document_id=doc_id,
        filename="guide.pdf",
        chunk_index=2,
        similarity_score=0.72,
        content="Chunk 3",
        source_metadata={},
    )

    # c2 appears in both rankings (#2 vector, #1 FTS) so RRF promotes it above c1 (#1 vector only).
    fused = _reciprocal_rank_fusion([c1, c2], [c2, c3], limit=2, rrf_k=60)
    assert [chunk.chunk_id for chunk in fused] == [c2.chunk_id, c1.chunk_id]


async def test_retrieve_relevant_chunks_runs_hybrid_search_with_query_text() -> None:
    db = _FakeAsyncSession(_sample_rows())
    query_vec = [0.5] + [0.0] * (settings.openai_embedding_dimensions - 1)

    chunks = await retrieve_relevant_chunks(
        db,  # type: ignore[arg-type]
        query_vec,
        top_k=2,
        query_text="pgvector HNSW index",
    )

    assert len(chunks) == 2
    assert len(db.statements) == 2
    vector_sql = str(db.statements[0].compile())
    fts_sql = str(db.statements[1].compile())
    assert "<=>" in vector_sql or "cosine_distance" in vector_sql.lower()
    assert "websearch_to_tsquery" in fts_sql.lower()
    assert "ts_rank_cd" in fts_sql.lower()
