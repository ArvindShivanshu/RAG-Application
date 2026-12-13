"""Unit and API tests for the document ingestion service and router."""

from __future__ import annotations

import io
import uuid
from datetime import UTC, datetime
from typing import Any

import docx
import httpx
import openai
import openpyxl
import pptx
import pytest
from fastapi.testclient import TestClient
from google.genai import errors as genai_errors
from langchain_core.documents import Document as LangChainDocument
from langchain_core.embeddings import Embeddings
from langchain_google_genai._common import GoogleGenerativeAIError

from app import main
from app.config import settings
from app.database import get_db
from app.ingestion_service import (
    EmbeddingGenerationError,
    FileTooLargeError,
    InvalidDocumentError,
    UnsupportedFileTypeError,
    _build_embedding_batches,
    delete_document,
    extract_documents,
    generate_embeddings,
    ingest_file,
    split_documents,
    validate_upload_metadata,
)
from app.models import Document, DocumentChunk, DocumentStatus
from app.openai_errors import format_openai_error
from app.routers import ingestion as ingestion_router


def _build_minimal_pdf(text: str) -> bytes:
    """Build a minimal valid single-page PDF containing ASCII text for pypdf tests."""
    escaped = text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
    stream_body = f"BT\n/F1 12 Tf\n72 720 Td\n({escaped}) Tj\nET\n".encode("ascii")

    objects = [
        b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
        b"2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
        (
            b"3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
            b"/Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n"
        ),
        b"4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
        (
            f"5 0 obj\n<< /Length {len(stream_body)} >>\nstream\n".encode("ascii")
            + stream_body
            + b"endstream\nendobj\n"
        ),
    ]

    pdf = bytearray(b"%PDF-1.4\n")
    offsets: list[int] = [0]
    for obj in objects:
        offsets.append(len(pdf))
        pdf.extend(obj)

    xref_offset = len(pdf)
    pdf.extend(f"xref\n0 {len(offsets)}\n0000000000 65535 f \n".encode("ascii"))
    for off in offsets[1:]:
        pdf.extend(f"{off:010d} 00000 n \n".encode("ascii"))
    trailer = f"trailer\n<< /Size {len(offsets)} /Root 1 0 R >>\nstartxref\n{xref_offset}\n%%EOF\n"
    pdf.extend(trailer.encode("ascii"))
    return bytes(pdf)


class _FakeEmbeddings(Embeddings):
    def __init__(self, dims: int = 1536, *, should_fail: bool = False) -> None:
        self._dims = dims
        self._should_fail = should_fail

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        if self._should_fail:
            raise RuntimeError("upstream error")
        return [[float(idx + 1)] + [0.0] * (self._dims - 1) for idx, _ in enumerate(texts)]

    def embed_query(self, text: str) -> list[float]:
        return [0.0] * self._dims


class _FakeAsyncSession:
    def __init__(self) -> None:
        self.added: list[Any] = []
        self.committed = 0
        self.rolled_back = 0

    def add(self, obj: Any) -> None:
        if isinstance(obj, Document) and obj.id is None:
            obj.id = uuid.uuid4()
        self.added.append(obj)

    def add_all(self, objs: list[Any]) -> None:
        for obj in objs:
            self.add(obj)

    async def flush(self) -> None:
        for obj in self.added:
            if isinstance(obj, Document):
                if obj.id is None:
                    obj.id = uuid.uuid4()
                if obj.uploaded_at is None:
                    obj.uploaded_at = datetime.now(UTC)

    async def commit(self) -> None:
        self.committed += 1

    async def rollback(self) -> None:
        self.rolled_back += 1

    async def refresh(self, obj: Any) -> None:
        if isinstance(obj, Document) and obj.uploaded_at is None:
            obj.uploaded_at = datetime.now(UTC)


def test_validate_upload_metadata_sanitizes_and_checks_rules() -> None:
    safe_name, ext = validate_upload_metadata("../../docs/notes.MD", 128)
    assert safe_name == "notes.MD"
    assert ext == ".md"

    with pytest.raises(UnsupportedFileTypeError):
        validate_upload_metadata("archive.zip", 100)

    with pytest.raises(InvalidDocumentError):
        validate_upload_metadata("empty.txt", 0)

    oversized = (settings.max_upload_size_mb * 1024 * 1024) + 1
    with pytest.raises(FileTooLargeError):
        validate_upload_metadata("huge.pdf", oversized)


def test_extract_documents_supports_pdf_txt_and_md() -> None:
    txt_docs = extract_documents("readme.txt", ".txt", b"\xef\xbb\xbfHello\x00 RAG")
    assert len(txt_docs) == 1
    assert txt_docs[0].page_content == "Hello RAG"
    assert txt_docs[0].metadata == {"source": "readme.txt", "file_type": ".txt"}

    md_docs = extract_documents("guide.md", ".md", b"# Heading\n\nBody text.")
    assert len(md_docs) == 1
    assert md_docs[0].metadata["file_type"] == ".md"

    pdf_bytes = _build_minimal_pdf("Hello RAG PDF")
    pdf_docs = extract_documents("sample.pdf", ".pdf", pdf_bytes)
    assert len(pdf_docs) == 1
    assert "Hello RAG PDF" in pdf_docs[0].page_content
    assert pdf_docs[0].metadata == {"source": "sample.pdf", "file_type": ".pdf", "page": 1}

    with pytest.raises(InvalidDocumentError):
        extract_documents("bad.pdf", ".pdf", b"not-a-pdf")


def test_split_documents_uses_chunk_size_1000_and_overlap_200() -> None:
    long_text = " ".join(f"word{i}" for i in range(450))
    docs = extract_documents("long.txt", ".txt", long_text.encode("utf-8"))

    chunks = split_documents(docs)

    assert len(chunks) >= 3
    assert all(len(c.page_content) <= 1000 for c in chunks)
    # Overlap of 200 ensures trailing words of chunk 0 appear in chunk 1.
    assert chunks[0].page_content[-80:] in chunks[1].page_content


async def test_ingest_file_persists_document_and_chunks() -> None:
    db = _FakeAsyncSession()
    fake_embeddings = _FakeEmbeddings(dims=settings.openai_embedding_dimensions)
    long_md = "# RAG Notes\n\n" + ("Retrieval augmented generation uses vectors. " * 60)

    document = await ingest_file(
        db,  # type: ignore[arg-type]
        filename="rag.md",
        content_type="text/markdown",
        data=long_md.encode("utf-8"),
        embeddings_client=fake_embeddings,
    )

    chunks = [item for item in db.added if isinstance(item, DocumentChunk)]
    assert document.status == DocumentStatus.INDEXED.value
    assert document.chunk_count == len(chunks)
    assert len(chunks) >= 2
    assert chunks[0].chunk_index == 0
    assert len(chunks[0].embedding) == settings.openai_embedding_dimensions
    assert chunks[0].source_metadata["source"] == "rag.md"
    assert chunks[0].source_metadata["document_id"] == str(document.id)
    assert db.committed == 1


async def test_ingest_file_marks_document_failed_on_embedding_error() -> None:
    db = _FakeAsyncSession()
    failing_embeddings = _FakeEmbeddings(should_fail=True)

    with pytest.raises(EmbeddingGenerationError):
        await ingest_file(
            db,  # type: ignore[arg-type]
            filename="broken.txt",
            content_type="text/plain",
            data=b"Some valid text content.",
            embeddings_client=failing_embeddings,
        )

    docs = [item for item in db.added if isinstance(item, Document)]
    assert len(docs) == 1
    assert docs[0].status == DocumentStatus.FAILED.value
    assert docs[0].error_message is not None
    assert db.committed == 1


def test_format_openai_error_surfaces_quota_and_scrubs_keys() -> None:
    req = httpx.Request("POST", "https://api.openai.com/v1/embeddings")
    rate_exc = openai.RateLimitError(
        "rate limit",
        response=httpx.Response(429, request=req),
        body={
            "code": "credit_balance_exhausted",
            "message": "You have no credits remaining.",
        },
    )
    msg, code = format_openai_error(rate_exc, operation="OpenAI embedding generation")
    assert code == 429
    assert "credit_balance_exhausted" in msg
    assert "You have no credits remaining." in msg

    auth_exc = openai.AuthenticationError(
        "auth",
        response=httpx.Response(401, request=req),
        body={
            "code": "invalid_api_key",
            "message": "Incorrect API key provided: sk-secret123456.",
        },
    )
    auth_msg, auth_code = format_openai_error(auth_exc, operation="OpenAI embedding generation")
    assert auth_code == 401
    assert "sk-secret123456" not in auth_msg
    assert "sk-***" in auth_msg


def test_ingestion_endpoints_upload_and_list(monkeypatch: pytest.MonkeyPatch) -> None:
    doc_id = uuid.uuid4()
    now = datetime.now(UTC)
    stored_doc = Document(
        id=doc_id,
        filename="architecture.md",
        content_type="text/markdown",
        file_size_bytes=42,
        uploaded_at=now,
        status=DocumentStatus.INDEXED.value,
        chunk_count=1,
        error_message=None,
        source_metadata={"filename": "architecture.md", "file_type": ".md"},
    )

    async def fake_init_db() -> None:
        return None

    async def fake_close_db() -> None:
        return None

    async def fake_get_db() -> Any:
        yield _FakeAsyncSession()

    async def fake_ingest_file(
        db: Any,
        *,
        filename: str | None,
        content_type: str | None,
        data: bytes,
        workspace_id: str | None = None,
    ) -> Document:
        assert filename == "architecture.md"
        assert data == b"# Arch\n\nFastAPI + pgvector"
        assert workspace_id == "ws-test-01"
        return stored_doc

    async def fake_list_documents(
        db: Any,
        *,
        limit: int = 50,
        offset: int = 0,
        workspace_id: str | None = None,
        include_ids: Any = None,
    ) -> tuple[list[Document], int]:
        assert workspace_id == "ws-test-01"
        return [stored_doc], 1

    monkeypatch.setattr(main, "init_db", fake_init_db)
    monkeypatch.setattr(main, "close_db", fake_close_db)
    monkeypatch.setattr(ingestion_router, "ingest_file", fake_ingest_file)
    monkeypatch.setattr(ingestion_router, "list_documents", fake_list_documents)
    main.app.dependency_overrides[get_db] = fake_get_db

    headers = {"X-Workspace-Id": "ws-test-01"}
    try:
        with TestClient(main.app) as client:
            no_ws_resp = client.get("/api/ingest/documents")
            assert no_ws_resp.status_code == 400
            no_ws_clear = client.delete("/api/ingest/documents")
            assert no_ws_clear.status_code == 400

            upload_resp = client.post(
                "/api/ingest/upload",
                headers=headers,
                files={
                    "file": ("architecture.md", b"# Arch\n\nFastAPI + pgvector", "text/markdown")
                },
            )
            assert upload_resp.status_code == 201
            assert upload_resp.json()["filename"] == "architecture.md"
            assert upload_resp.json()["status"] == "indexed"
            assert upload_resp.json()["chunk_count"] == 1

            bad_resp = client.post(
                "/api/ingest/upload",
                headers=headers,
                files={"file": ("malware.exe", b"binary", "application/octet-stream")},
            )
            assert bad_resp.status_code == 400

            list_resp = client.get("/api/ingest/documents", headers=headers)
            assert list_resp.status_code == 200
            body = list_resp.json()
            assert body["total"] == 1
            assert len(body["documents"]) == 1
            assert body["documents"][0]["id"] == str(doc_id)

            async def fake_delete_document(
                db: Any,
                target_id: uuid.UUID,
                *,
                workspace_id: str | None = None,
            ) -> bool:
                assert workspace_id == "ws-test-01"
                return target_id == doc_id

            async def fake_clear_documents(
                db: Any,
                *,
                workspace_id: str | None = None,
            ) -> int:
                assert workspace_id == "ws-test-01"
                return 1

            monkeypatch.setattr(ingestion_router, "delete_document", fake_delete_document)
            monkeypatch.setattr(ingestion_router, "clear_documents", fake_clear_documents)

            del_one = client.delete(f"/api/ingest/documents/{doc_id}", headers=headers)
            assert del_one.status_code == 200
            assert del_one.json() == {"deleted_count": 1}

            missing = client.delete(f"/api/ingest/documents/{uuid.uuid4()}", headers=headers)
            assert missing.status_code == 404

            cleared = client.delete("/api/ingest/documents", headers=headers)
            assert cleared.status_code == 200
            assert cleared.json() == {"deleted_count": 1}
    finally:
        main.app.dependency_overrides.clear()


def test_build_embedding_batches_respects_count_and_token_limits() -> None:
    texts = ["a" * 3000 for _ in range(5)]  # ~1000 estimated tokens each
    batches = _build_embedding_batches(texts, max_chunks=4, max_tokens=2200)
    assert [len(b) for b in batches] == [2, 2, 1]


class _TransientRateLimitEmbeddings(Embeddings):
    def __init__(self, dims: int = 1536, *, permanent: bool = False) -> None:
        self._dims = dims
        self._permanent = permanent
        self.calls = 0

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        self.calls += 1
        if self.calls == 1:
            if self._permanent:
                req = httpx.Request("POST", "https://api.openai.com/v1/embeddings")
                raise openai.RateLimitError(
                    "no credits",
                    response=httpx.Response(429, request=req),
                    body={
                        "code": "credit_balance_exhausted",
                        "message": "You have no credits remaining.",
                    },
                )
            cause = genai_errors.ClientError(
                429,
                {
                    "error": {
                        "code": 429,
                        "status": "RESOURCE_EXHAUSTED",
                        "message": (
                            "Embed content tokens per minute limit exceeded on Free Tier. "
                            "Please retry in 30.9499s."
                        ),
                    }
                },
                None,
            )
            err = GoogleGenerativeAIError("Error embedding content")
            err.__cause__ = cause
            raise err
        return [[0.5] * self._dims for _ in texts]

    def embed_query(self, text: str) -> list[float]:
        return [0.5] * self._dims


async def test_generate_embeddings_retries_on_tpm_rate_limit_and_recovers() -> None:
    sleep_delays: list[float] = []

    async def fake_sleep(seconds: float) -> None:
        sleep_delays.append(seconds)

    client = _TransientRateLimitEmbeddings(dims=settings.embedding_dimensions)
    chunks = [
        LangChainDocument(page_content="Chunk text one"),
        LangChainDocument(page_content="Two"),
    ]

    vectors = await generate_embeddings(chunks, embeddings_client=client, sleep_fn=fake_sleep)

    assert len(vectors) == 2
    assert client.calls == 2
    assert len(sleep_delays) == 1
    assert sleep_delays[0] == pytest.approx(32.4499, rel=1e-3)


async def test_generate_embeddings_fails_immediately_on_permanent_quota() -> None:
    sleep_delays: list[float] = []

    async def fake_sleep(seconds: float) -> None:
        sleep_delays.append(seconds)

    client = _TransientRateLimitEmbeddings(dims=settings.embedding_dimensions, permanent=True)
    chunks = [LangChainDocument(page_content="Chunk text")]

    with pytest.raises(EmbeddingGenerationError, match="credit_balance_exhausted"):
        await generate_embeddings(chunks, embeddings_client=client, sleep_fn=fake_sleep)

    assert client.calls == 1
    assert sleep_delays == []


def test_extract_documents_supports_docx_pptx_xlsx_csv_html_and_json() -> None:
    word_doc = docx.Document()
    word_doc.add_heading("Service Policy", level=1)
    word_doc.add_paragraph("Standard SLA applies.")
    word_table = word_doc.add_table(rows=2, cols=2)
    word_table.cell(0, 0).text = "Tier"
    word_table.cell(0, 1).text = "SLA"
    word_table.cell(1, 0).text = "Enterprise"
    word_table.cell(1, 1).text = "30m"
    docx_buf = io.BytesIO()
    word_doc.save(docx_buf)

    docx_docs = extract_documents("policy.docx", ".docx", docx_buf.getvalue())
    assert len(docx_docs) == 1
    assert "Service Policy" in docx_docs[0].page_content
    assert "| Tier | SLA |" in docx_docs[0].page_content
    assert "| Enterprise | 30m |" in docx_docs[0].page_content
    assert docx_docs[0].metadata == {"source": "policy.docx", "file_type": ".docx"}

    deck = pptx.Presentation()
    slide = deck.slides.add_slide(deck.slide_layouts[1])
    assert slide.shapes.title is not None
    slide.shapes.title.text = "Q4 Roadmap"
    slide.notes_slide.notes_text_frame.text = "Target launch in December."
    pptx_buf = io.BytesIO()
    deck.save(pptx_buf)

    pptx_docs = extract_documents("roadmap.pptx", ".pptx", pptx_buf.getvalue())
    assert len(pptx_docs) == 1
    assert "Q4 Roadmap" in pptx_docs[0].page_content
    assert "Target launch in December." in pptx_docs[0].page_content
    assert pptx_docs[0].metadata == {"source": "roadmap.pptx", "file_type": ".pptx", "slide": 1}

    wb = openpyxl.Workbook()
    ws = wb.active
    assert ws is not None
    ws.title = "Plans"
    ws.append(["Plan", "Price"])
    ws.append(["Pro", "$49"])
    xlsx_buf = io.BytesIO()
    wb.save(xlsx_buf)

    xlsx_docs = extract_documents("pricing.xlsx", ".xlsx", xlsx_buf.getvalue())
    assert len(xlsx_docs) == 1
    assert "## Sheet: Plans" in xlsx_docs[0].page_content
    assert "| Pro | $49 |" in xlsx_docs[0].page_content
    assert xlsx_docs[0].metadata == {
        "source": "pricing.xlsx",
        "file_type": ".xlsx",
        "sheet": "Plans",
    }

    csv_docs = extract_documents("users.csv", ".csv", b"name,role\nAlice,Admin\n")
    assert "| name | role |" in csv_docs[0].page_content
    assert "| Alice | Admin |" in csv_docs[0].page_content

    html_docs = extract_documents(
        "guide.html",
        ".html",
        b"<html><script>alert(1)</script><body><h1>Guide</h1><p>Welcome.</p></body></html>",
    )
    assert "alert(1)" not in html_docs[0].page_content
    assert "Guide" in html_docs[0].page_content
    assert "Welcome." in html_docs[0].page_content

    json_docs = extract_documents("config.json", ".json", b'{"service":"rag","port":8000}')
    assert '"service": "rag"' in json_docs[0].page_content

    with pytest.raises(InvalidDocumentError):
        extract_documents("broken.docx", ".docx", b"not-a-docx")
    with pytest.raises(InvalidDocumentError):
        extract_documents("broken.pptx", ".pptx", b"not-a-pptx")
    with pytest.raises(InvalidDocumentError):
        extract_documents("broken.json", ".json", b"{bad json")
    with pytest.raises(UnsupportedFileTypeError, match=r"\.docx"):
        validate_upload_metadata("legacy.doc", 512)


def test_extract_documents_handles_real_world_csv_encodings_delimiters_and_edge_cases() -> None:
    # Windows-1252 / Latin-1 CSV from Excel with currency and accented characters
    cp1252_csv = "item,price\nCafé Latte,€4.50\n".encode("cp1252")
    cp1252_docs = extract_documents("sales.csv", ".csv", cp1252_csv)
    assert "| Café Latte | €4.50 |" in cp1252_docs[0].page_content

    # BOMless UTF-16LE CSV
    utf16_csv = "name,role\nAlice,Admin\n".encode("utf-16-le")
    utf16_docs = extract_documents("staff_utf16.csv", ".csv", utf16_csv)
    assert "| Alice | Admin |" in utf16_docs[0].page_content

    # Legacy Mac CR-only line endings + embedded NUL byte
    mac_csv = b"name,role\rAlice\x00,Admin\rBob,User\r"
    mac_docs = extract_documents("mac.csv", ".csv", mac_csv)
    assert "| Alice | Admin |" in mac_docs[0].page_content
    assert "| Bob | User |" in mac_docs[0].page_content

    # Semicolon delimiter and Excel sep= directive
    semi_docs = extract_documents("eu.csv", ".csv", b"name;role\nAlice;Admin\n")
    assert "| name | role |" in semi_docs[0].page_content
    assert "| Alice | Admin |" in semi_docs[0].page_content

    sep_docs = extract_documents("sep.csv", ".csv", b"sep=;\nname;role\nBob;Editor\n")
    assert "sep=" not in sep_docs[0].page_content
    assert "| Bob | Editor |" in sep_docs[0].page_content

    # Wide field >128KB (exceeds Python default csv.field_size_limit) and unclosed quotes
    large_cell = b"id,payload\n1," + (b"x" * 160_000) + b"\n"
    large_docs = extract_documents("wide.csv", ".csv", large_cell)
    assert len(split_documents(large_docs)) > 1

    bad_quote_docs = extract_documents("quotes.csv", ".csv", b'id,note\n1,"unclosed\n2,ok\n')
    assert "unclosed" in bad_quote_docs[0].page_content

    # Binary payload disguised as .csv fails cleanly as InvalidDocumentError
    fake_png = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR" + (b"\x01\x02\x03\x04" * 30)
    with pytest.raises(InvalidDocumentError):
        extract_documents("image.csv", ".csv", fake_png)

    # Multi-chunk CSV splits into header-preserving documents
    rows = ["id,name,team"] + [f"{i},User {i},Platform" for i in range(90)]
    multi_docs = extract_documents("team.csv", ".csv", "\n".join(rows).encode("utf-8"))
    multi_chunks = split_documents(multi_docs)
    assert len(multi_chunks) >= 2
    assert all("| id | name | team |" in chunk.page_content for chunk in multi_chunks)


@pytest.mark.asyncio
async def test_ingest_file_persists_workspace_id(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "embedding_dimensions", 4)
    db = _FakeAsyncSession()
    embeddings = _FakeEmbeddings(dims=4)

    doc = await ingest_file(
        db,  # type: ignore[arg-type]
        filename="private.txt",
        content_type="text/plain",
        data=b"Private device notes for workspace isolation.",
        workspace_id="device-a",
        embeddings_client=embeddings,
    )
    assert doc.workspace_id == "device-a"


@pytest.mark.asyncio
async def test_delete_document_blocks_cross_workspace_deletion() -> None:
    doc_id = uuid.uuid4()
    doc = Document(
        id=doc_id,
        workspace_id="device-a",
        filename="private.txt",
        content_type="text/plain",
        file_size_bytes=10,
        status=DocumentStatus.INDEXED.value,
        chunk_count=1,
        source_metadata={},
    )

    class _IsolationSession:
        def __init__(self) -> None:
            self.deleted = False

        async def get(self, model: Any, key: Any) -> Any:
            return doc if key == doc_id else None

        async def execute(self, stmt: Any) -> Any:
            self.deleted = True
            return None

        async def commit(self) -> None:
            return None

    db = _IsolationSession()
    assert await delete_document(db, doc_id, workspace_id="device-b") is False  # type: ignore[arg-type]
    assert db.deleted is False
    assert await delete_document(db, doc_id, workspace_id="device-a") is True  # type: ignore[arg-type]
    assert db.deleted is True


def test_extract_documents_rejects_invalid_magic_bytes() -> None:
    with pytest.raises(InvalidDocumentError, match="Invalid PDF file header"):
        extract_documents("fake.pdf", ".pdf", b"not actually a pdf")

    with pytest.raises(InvalidDocumentError, match="Invalid DOCX file header"):
        extract_documents("fake.docx", ".docx", b"not actually a zip")
