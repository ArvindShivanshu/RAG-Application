"""Document extraction, chunking, OpenAI embedding, and pgvector persistence service."""

from __future__ import annotations

import asyncio
import csv
import io
import json
import logging
import re
import uuid
import xml.etree.ElementTree as ET
import zipfile
from collections.abc import Awaitable, Callable, Sequence
from html.parser import HTMLParser
from itertools import islice
from pathlib import Path
from typing import Any

import docx
import openpyxl
import pptx
from docx.opc.exceptions import PackageNotFoundError as DocxPackageNotFoundError
from docx.table import Table as DocxTable
from docx.text.paragraph import Paragraph as DocxParagraph
from langchain_core.documents import Document as LangChainDocument
from langchain_core.embeddings import Embeddings
from langchain_text_splitters import RecursiveCharacterTextSplitter
from openpyxl.utils.exceptions import InvalidFileException
from pptx.exc import PackageNotFoundError as PptxPackageNotFoundError
from pptx.shapes.group import GroupShape
from pypdf import PdfReader
from pypdf.errors import PdfReadError
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai_provider import ProviderConfigurationError, build_embeddings, format_provider_error
from app.config import settings
from app.models import Document, DocumentChunk, DocumentStatus

logger = logging.getLogger(__name__)

SUPPORTED_EXTENSIONS = frozenset(
    {
        ".pdf",
        ".docx",
        ".pptx",
        ".xlsx",
        ".csv",
        ".tsv",
        ".txt",
        ".md",
        ".markdown",
        ".rst",
        ".html",
        ".htm",
        ".json",
        ".xml",
        ".yaml",
        ".yml",
        ".log",
    }
)
_LEGACY_OFFICE_HINTS = {
    ".doc": " Convert legacy '.doc' files to '.docx' or '.pdf'.",
    ".ppt": " Convert legacy '.ppt' files to '.pptx' or '.pdf'.",
    ".xls": " Convert legacy '.xls' files to '.xlsx', '.csv', or '.pdf'.",
}
_EMBED_BATCH_MAX_CHUNKS = 24
_EMBED_BATCH_MAX_TOKENS = 10_000
_EMBED_MAX_RETRIES_PER_BATCH = 5
_RETRY_DELAY_RE = re.compile(r"retry\s+in\s+(\d+(?:\.\d+)?)s", re.IGNORECASE)
_PERMANENT_QUOTA_RE = re.compile(
    r"(?:credit_balance_exhausted|insufficient_quota|limit:\s*0\b|per\s*day|perday|daily)",
    re.IGNORECASE,
)


class IngestionError(Exception):
    """Base exception for ingestion failures mapped to HTTP status codes."""

    def __init__(self, message: str, *, status_code: int = 400) -> None:
        super().__init__(message)
        self.status_code = status_code


class UnsupportedFileTypeError(IngestionError):
    """Raised when an uploaded file has an unsupported extension."""

    def __init__(self, extension: str) -> None:
        allowed = ", ".join(sorted(SUPPORTED_EXTENSIONS))
        hint = _LEGACY_OFFICE_HINTS.get(extension.lower(), "")
        super().__init__(
            f"Unsupported file type '{extension or '<none>'}'.{hint} Allowed types: {allowed}.",
            status_code=400,
        )


class InvalidDocumentError(IngestionError):
    """Raised when an uploaded file is empty, malformed, or yields no text."""

    def __init__(self, message: str) -> None:
        super().__init__(message, status_code=400)


class FileTooLargeError(IngestionError):
    """Raised when an uploaded file exceeds the configured size limit."""

    def __init__(self, max_size_mb: int) -> None:
        super().__init__(
            f"Uploaded file exceeds the maximum allowed size of {max_size_mb} MB.",
            status_code=413,
        )


class EmbeddingConfigurationError(IngestionError):
    """Raised when the active AI provider API key is missing or a placeholder."""

    def __init__(self, message: str | None = None) -> None:
        super().__init__(
            message or "AI provider API key is not configured. Set it in `.env` before ingesting.",
            status_code=503,
        )


class EmbeddingGenerationError(IngestionError):
    """Raised when OpenAI embedding generation or database persistence fails."""

    def __init__(
        self,
        message: str = "Failed to generate embeddings for document.",
        *,
        status_code: int = 502,
    ) -> None:
        super().__init__(message, status_code=status_code)


def validate_filename_and_extension(filename: str | None) -> tuple[str, str]:
    """Sanitize filename and verify it has a supported document extension."""
    if not filename or not filename.strip():
        raise InvalidDocumentError("Uploaded file must include a filename.")

    safe_name = Path(filename).name.strip()
    if not safe_name:
        raise InvalidDocumentError("Uploaded file must include a valid filename.")

    extension = Path(safe_name).suffix.lower()
    if extension not in SUPPORTED_EXTENSIONS:
        raise UnsupportedFileTypeError(extension)

    return safe_name, extension


def validate_upload_metadata(filename: str | None, size_bytes: int) -> tuple[str, str]:
    """Sanitize filename and validate file extension and size bounds."""
    safe_name, extension = validate_filename_and_extension(filename)

    if size_bytes <= 0:
        raise InvalidDocumentError("Uploaded file is empty.")

    max_bytes = settings.max_upload_size_mb * 1024 * 1024
    if size_bytes > max_bytes:
        raise FileTooLargeError(settings.max_upload_size_mb)

    return safe_name, extension


def _clean_text(text: str) -> str:
    """Strip NUL bytes and collapse excessive whitespace to save embedding tokens."""
    cleaned = text.replace("\x00", "")
    cleaned = re.sub(r"[ \t]{2,}", " ", cleaned)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned)
    return cleaned.strip()


def _looks_binary_text(text: str) -> bool:
    """Return True when decoded text contains excessive non-whitespace control characters."""
    if not text:
        return False
    sample = text[:4096]
    control_count = sum(
        1 for ch in sample if ord(ch) < 32 and ch not in ("\n", "\r", "\t")
    )
    return (control_count / len(sample)) > 0.05


def _decode_text_bytes(data: bytes) -> str:
    """Decode UTF-8 (with BOM), UTF-16 (with/without BOM), or Windows-1252/Latin-1 bytes."""
    if data.startswith((b"\xff\xfe", b"\xfe\xff")):
        try:
            decoded = data.decode("utf-16")
            return decoded.replace("\x00", "")
        except UnicodeDecodeError as exc:
            raise InvalidDocumentError("Uploaded UTF-16 file could not be decoded.") from exc

    # Heuristic for BOMless UTF-16 exports containing frequent NUL padding bytes.
    if len(data) >= 4 and len(data) % 2 == 0 and b"\x00" in data[:128]:
        sample = data[:512]
        even_nulls = sum(1 for i in range(0, len(sample), 2) if sample[i] == 0)
        odd_nulls = sum(1 for i in range(1, len(sample), 2) if sample[i] == 0)
        half = max(1, len(sample) // 2)
        if odd_nulls / half > 0.4:
            try:
                return data.decode("utf-16-le").replace("\x00", "")
            except UnicodeDecodeError:
                pass
        if even_nulls / half > 0.4:
            try:
                return data.decode("utf-16-be").replace("\x00", "")
            except UnicodeDecodeError:
                pass

    for encoding in ("utf-8-sig", "cp1252", "latin-1"):
        try:
            decoded = data.decode(encoding)
        except UnicodeDecodeError:
            continue
        cleaned = decoded.replace("\x00", "")
        if _looks_binary_text(cleaned):
            raise InvalidDocumentError(
                "Uploaded file appears to be binary rather than readable text."
            )
        return cleaned

    raise InvalidDocumentError("Uploaded text file could not be decoded as readable text.")


def _format_markdown_table_blocks(
    raw_rows: Sequence[Sequence[Any]],
    *,
    max_rows_per_block: int = 25,
    max_chars_per_block: int | None = None,
) -> list[str]:
    """Format tabular rows into one or more header-preserving Markdown table blocks."""
    cleaned_rows: list[list[str]] = []
    for row in raw_rows:
        cells = [
            re.sub(r"\s+", " ", "" if cell is None else str(cell)).replace("|", "\\|").strip()
            for cell in row
        ]
        while cells and not cells[-1]:
            cells.pop()
        if any(cells):
            cleaned_rows.append(cells)

    if not cleaned_rows:
        return []

    col_count = max(len(r) for r in cleaned_rows)
    padded = [r + [""] * (col_count - len(r)) for r in cleaned_rows]
    if len(padded) == 1:
        single = " | ".join(c for c in padded[0] if c)
        return [single] if single else []

    headers = padded[0]
    header_line = "| " + " | ".join(headers) + " |"
    divider_line = "| " + " | ".join(["---"] * col_count) + " |"
    header_overhead = len(header_line) + len(divider_line) + 2
    data_rows = padded[1:]

    blocks: list[str] = []
    batch: list[str] = []
    batch_chars = header_overhead

    for row in data_rows:
        row_line = "| " + " | ".join(row) + " |"
        exceeds_rows = len(batch) >= max_rows_per_block
        exceeds_chars = (
            max_chars_per_block is not None
            and batch
            and batch_chars + len(row_line) + 1 > max_chars_per_block
        )
        if exceeds_rows or exceeds_chars:
            blocks.append("\n".join([header_line, divider_line, *batch]))
            batch = []
            batch_chars = header_overhead
        batch.append(row_line)
        batch_chars += len(row_line) + 1

    if batch:
        blocks.append("\n".join([header_line, divider_line, *batch]))
    return blocks


def _format_markdown_table(
    raw_rows: Sequence[Sequence[Any]],
    *,
    max_rows_per_block: int = 25,
) -> str:
    """Format tabular rows into header-preserving Markdown table block(s)."""
    return "\n\n".join(
        _format_markdown_table_blocks(raw_rows, max_rows_per_block=max_rows_per_block)
    )


_MAX_PDF_PAGES = 500
_MAX_PPTX_GROUP_DEPTH = 10
_MAX_XLSX_SHEETS = 50
_MAX_XLSX_ROWS_PER_SHEET = 50_000
_MAX_ZIP_ENTRIES = 2_000
_MAX_ZIP_UNCOMPRESSED_BYTES = 100 * 1024 * 1024
_MAX_ZIP_COMPRESSION_RATIO = 100

_CANONICAL_CONTENT_TYPES: dict[str, str] = {
    ".pdf": "application/pdf",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".csv": "text/csv",
    ".tsv": "text/tab-separated-values",
    ".txt": "text/plain",
    ".md": "text/markdown",
    ".html": "text/html",
    ".htm": "text/html",
    ".json": "application/json",
    ".rst": "text/x-rst",
    ".xml": "application/xml",
    ".yaml": "application/yaml",
    ".yml": "application/yaml",
    ".log": "text/plain",
}


def _validate_zip_archive(data: bytes, label: str) -> None:
    """Inspect a ZIP-backed Office archive to reject zip bombs and malformed containers."""
    if not data.startswith((b"PK\x03\x04", b"PK\x05\x06")):
        raise InvalidDocumentError(f"Invalid {label} file header.")
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            infos = zf.infolist()
            if len(infos) > _MAX_ZIP_ENTRIES:
                raise InvalidDocumentError(
                    f"Uploaded {label} archive exceeds maximum entry limit ({_MAX_ZIP_ENTRIES})."
                )
            total_uncompressed = sum(info.file_size for info in infos)
            if total_uncompressed > _MAX_ZIP_UNCOMPRESSED_BYTES:
                raise InvalidDocumentError(
                    f"Uploaded {label} archive exceeds maximum uncompressed size limit."
                )
            total_compressed = max(sum(info.compress_size for info in infos), 1)
            if total_uncompressed / total_compressed > _MAX_ZIP_COMPRESSION_RATIO:
                raise InvalidDocumentError(
                    f"Uploaded {label} archive has a suspicious compression ratio."
                )
    except zipfile.BadZipFile as exc:
        raise InvalidDocumentError(
            f"Could not parse the uploaded {label} file. Verify it is an unencrypted archive."
        ) from exc


def _extract_pdf_documents(filename: str, extension: str, data: bytes) -> list[LangChainDocument]:
    """Extract per-page text from PDF bytes using pypdf."""
    if not data.lstrip().startswith(b"%PDF-"):
        raise InvalidDocumentError("Invalid PDF file header.")
    try:
        reader = PdfReader(io.BytesIO(data))
    except (PdfReadError, OSError, ValueError) as exc:
        raise InvalidDocumentError("Could not parse the uploaded PDF file.") from exc

    if reader.is_encrypted:
        raise InvalidDocumentError("Encrypted PDF files are not supported.")
    if len(reader.pages) > _MAX_PDF_PAGES:
        raise InvalidDocumentError(
            f"Uploaded PDF exceeds maximum supported page count ({_MAX_PDF_PAGES})."
        )

    documents: list[LangChainDocument] = []
    for page_index, page in enumerate(reader.pages, start=1):
        text = _clean_text(page.extract_text() or "")
        if text:
            documents.append(
                LangChainDocument(
                    page_content=text,
                    metadata={
                        "source": filename,
                        "file_type": extension,
                        "page": page_index,
                    },
                )
            )

    if not documents:
        raise InvalidDocumentError("No extractable text found in the uploaded PDF file.")
    return documents


def _extract_docx_documents(
    filename: str,
    extension: str,
    data: bytes,
) -> list[LangChainDocument]:
    """Extract ordered paragraphs and Markdown-formatted tables from a DOCX file."""
    _validate_zip_archive(data, "DOCX")
    try:
        word_doc = docx.Document(io.BytesIO(data))
    except (
        DocxPackageNotFoundError,
        zipfile.BadZipFile,
        ET.ParseError,
        KeyError,
        OSError,
        ValueError,
    ) as exc:
        raise InvalidDocumentError(
            "Could not parse the uploaded DOCX file. Verify it is an unencrypted .docx archive."
        ) from exc

    blocks: list[str] = []
    for item in word_doc.iter_inner_content():
        if isinstance(item, DocxParagraph):
            text = _clean_text(item.text)
            if text:
                blocks.append(text)
        elif isinstance(item, DocxTable):
            rows = [[cell.text for cell in row.cells] for row in item.rows]
            table_md = _format_markdown_table(rows)
            if table_md:
                blocks.append(table_md)

    cleaned = _clean_text("\n\n".join(blocks))
    if not cleaned:
        raise InvalidDocumentError("Uploaded DOCX file contains no extractable text.")

    return [
        LangChainDocument(
            page_content=cleaned,
            metadata={"source": filename, "file_type": extension},
        )
    ]


def _collect_pptx_shape_blocks(shape: Any, *, depth: int = 0) -> list[str]:
    """Recursively extract text and Markdown tables from PowerPoint shapes."""
    if depth > _MAX_PPTX_GROUP_DEPTH:
        return []
    blocks: list[str] = []
    if isinstance(shape, GroupShape):
        for child in shape.shapes:
            blocks.extend(_collect_pptx_shape_blocks(child, depth=depth + 1))
        return blocks

    if getattr(shape, "has_text_frame", False) and shape.text_frame is not None:
        para_lines = [p.text.strip() for p in shape.text_frame.paragraphs if p.text.strip()]
        if para_lines:
            blocks.append("\n".join(para_lines))

    if getattr(shape, "has_table", False) and shape.table is not None:
        rows = [[cell.text for cell in row.cells] for row in shape.table.rows]
        table_md = _format_markdown_table(rows)
        if table_md:
            blocks.append(table_md)

    return blocks


def _extract_pptx_documents(
    filename: str,
    extension: str,
    data: bytes,
) -> list[LangChainDocument]:
    """Extract per-slide text, tables, and speaker notes from a PPTX presentation."""
    _validate_zip_archive(data, "PPTX")
    try:
        presentation = pptx.Presentation(io.BytesIO(data))
    except (
        PptxPackageNotFoundError,
        zipfile.BadZipFile,
        ET.ParseError,
        KeyError,
        OSError,
        ValueError,
    ) as exc:
        raise InvalidDocumentError(
            "Could not parse the uploaded PPTX file. Verify it is an unencrypted .pptx deck."
        ) from exc

    documents: list[LangChainDocument] = []
    for slide_index, slide in enumerate(presentation.slides, start=1):
        blocks: list[str] = []
        for shape in slide.shapes:
            blocks.extend(_collect_pptx_shape_blocks(shape))

        if slide.has_notes_slide and slide.notes_slide.notes_text_frame is not None:
            notes = _clean_text(slide.notes_slide.notes_text_frame.text)
            if notes:
                blocks.append(f"Speaker Notes: {notes}")

        content = _clean_text("\n\n".join(blocks))
        if content:
            documents.append(
                LangChainDocument(
                    page_content=content,
                    metadata={
                        "source": filename,
                        "file_type": extension,
                        "slide": slide_index,
                    },
                )
            )

    if not documents:
        raise InvalidDocumentError("No extractable text found in the uploaded PPTX file.")
    return documents


def _extract_xlsx_documents(
    filename: str,
    extension: str,
    data: bytes,
) -> list[LangChainDocument]:
    """Extract non-empty worksheets as Markdown tables from an XLSX workbook."""
    _validate_zip_archive(data, "XLSX")
    try:
        workbook = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    except (
        InvalidFileException,
        zipfile.BadZipFile,
        ET.ParseError,
        KeyError,
        OSError,
        ValueError,
    ) as exc:
        raise InvalidDocumentError(
            "Could not parse the uploaded XLSX file. Verify it is an unencrypted workbook."
        ) from exc

    documents: list[LangChainDocument] = []
    try:
        for sheet in islice(workbook.worksheets, _MAX_XLSX_SHEETS):
            rows = list(islice(sheet.iter_rows(values_only=True), _MAX_XLSX_ROWS_PER_SHEET))
            table_md = _format_markdown_table(rows)
            if table_md:
                documents.append(
                    LangChainDocument(
                        page_content=f"## Sheet: {sheet.title}\n\n{table_md}",
                        metadata={
                            "source": filename,
                            "file_type": extension,
                            "sheet": sheet.title,
                        },
                    )
                )
    finally:
        workbook.close()

    if not documents:
        raise InvalidDocumentError("Uploaded XLSX workbook contains no extractable data.")
    return documents


def _set_safe_csv_field_limit(target_bytes: int = 10 * 1024 * 1024) -> None:
    """Ensure csv.field_size_limit accommodates wide text/JSON cells without overflowing."""
    current = csv.field_size_limit()
    if current >= target_bytes:
        return
    limit = target_bytes
    while limit > current:
        try:
            csv.field_size_limit(limit)
            return
        except OverflowError:
            limit //= 2


def _detect_csv_delimiter(text: str, extension: str) -> tuple[str, str]:
    """Resolve delimiter (honoring Excel 'sep=<char>' directive and common delimiters)."""
    default_delim = "\t" if extension == ".tsv" else ","
    lines = text.splitlines()
    if lines:
        sep_match = re.match(r"^\s*sep=([^\s\w]|\\t|\t)\s*$", lines[0], re.IGNORECASE)
        if sep_match:
            raw_sep = sep_match.group(1)
            explicit_delim = "\t" if raw_sep.lower() == "\\t" else raw_sep
            remaining = "\n".join(lines[1:])
            return explicit_delim, remaining

    if extension == ".tsv":
        return "\t", text

    sample = "\n".join(line for line in lines[:20] if line.strip())[:4096]
    if sample:
        try:
            dialect = csv.Sniffer().sniff(sample, delimiters=",;\t|")
            return dialect.delimiter, text
        except csv.Error:
            pass

    return default_delim, text


def _extract_delimited_documents(
    filename: str,
    extension: str,
    data: bytes,
) -> list[LangChainDocument]:
    """Extract CSV or TSV rows into header-preserving, chunk-sized Markdown table documents."""
    decoded = _decode_text_bytes(data).replace("\x00", "").replace("\r\n", "\n").replace("\r", "\n")
    if not decoded.strip():
        raise InvalidDocumentError("Uploaded delimited file contains no extractable data.")

    _set_safe_csv_field_limit()
    delimiter, csv_body = _detect_csv_delimiter(decoded, extension)

    try:
        rows = list(csv.reader(io.StringIO(csv_body), delimiter=delimiter))
    except csv.Error:
        rows = [
            line.split(delimiter)
            for line in csv_body.splitlines()
            if line.strip()
        ]

    max_block_chars = max(400, settings.chunk_size - 40)
    blocks = _format_markdown_table_blocks(
        rows,
        max_rows_per_block=30,
        max_chars_per_block=max_block_chars,
    )
    documents = [
        LangChainDocument(
            page_content=cleaned,
            metadata={"source": filename, "file_type": extension},
        )
        for block in blocks
        if (cleaned := _clean_text(block))
    ]
    if not documents:
        raise InvalidDocumentError("Uploaded delimited file contains no extractable data.")

    return documents


class _ReadableHTMLParser(HTMLParser):
    """Lightweight HTML-to-text extractor skipping scripts, styles, and SVGs."""

    _SKIP_TAGS = frozenset({"script", "style", "noscript", "svg"})
    _BLOCK_TAGS = frozenset(
        {
            "p",
            "div",
            "section",
            "article",
            "li",
            "tr",
            "br",
            "hr",
            "h1",
            "h2",
            "h3",
            "h4",
            "h5",
            "h6",
        }
    )

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self._skip_depth = 0
        self._parts: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        lower = tag.lower()
        if lower in self._SKIP_TAGS:
            self._skip_depth += 1
        elif self._skip_depth == 0:
            if lower in self._BLOCK_TAGS:
                self._parts.append("\n")
            elif lower in ("td", "th"):
                self._parts.append(" | ")

    def handle_endtag(self, tag: str) -> None:
        lower = tag.lower()
        if lower in self._SKIP_TAGS and self._skip_depth > 0:
            self._skip_depth -= 1
        elif self._skip_depth == 0 and lower in self._BLOCK_TAGS:
            self._parts.append("\n")

    def handle_data(self, data: str) -> None:
        if self._skip_depth == 0 and data:
            self._parts.append(data)

    def get_text(self) -> str:
        return "".join(self._parts)


def _extract_html_documents(
    filename: str,
    extension: str,
    data: bytes,
) -> list[LangChainDocument]:
    """Extract readable text from HTML documents while stripping script/style blocks."""
    decoded = _decode_text_bytes(data)
    parser = _ReadableHTMLParser()
    parser.feed(decoded)
    parser.close()
    cleaned = _clean_text(parser.get_text())
    if not cleaned:
        raise InvalidDocumentError("Uploaded HTML file contains no extractable text.")

    return [
        LangChainDocument(
            page_content=cleaned,
            metadata={"source": filename, "file_type": extension},
        )
    ]


def _extract_json_documents(
    filename: str,
    extension: str,
    data: bytes,
) -> list[LangChainDocument]:
    """Validate and format JSON content for semantic indexing."""
    decoded = _decode_text_bytes(data)
    try:
        parsed = json.loads(decoded)
    except json.JSONDecodeError as exc:
        raise InvalidDocumentError("Could not parse the uploaded JSON file.") from exc

    formatted = _clean_text(json.dumps(parsed, indent=2, ensure_ascii=False))
    if not formatted:
        raise InvalidDocumentError("Uploaded JSON file contains no extractable data.")

    return [
        LangChainDocument(
            page_content=formatted,
            metadata={"source": filename, "file_type": extension},
        )
    ]


def _extract_text_documents(
    filename: str,
    extension: str,
    data: bytes,
) -> list[LangChainDocument]:
    """Decode plain text, Markdown, YAML, XML, or log bytes into a LangChain Document."""
    decoded = _decode_text_bytes(data)
    cleaned = _clean_text(decoded)
    if not cleaned:
        raise InvalidDocumentError("Uploaded file contains no extractable text.")

    return [
        LangChainDocument(
            page_content=cleaned,
            metadata={
                "source": filename,
                "file_type": extension,
            },
        )
    ]


ExtractorFn = Callable[[str, str, bytes], list[LangChainDocument]]

_EXTRACTORS: dict[str, ExtractorFn] = {
    ".pdf": _extract_pdf_documents,
    ".docx": _extract_docx_documents,
    ".pptx": _extract_pptx_documents,
    ".xlsx": _extract_xlsx_documents,
    ".csv": _extract_delimited_documents,
    ".tsv": _extract_delimited_documents,
    ".html": _extract_html_documents,
    ".htm": _extract_html_documents,
    ".json": _extract_json_documents,
    ".txt": _extract_text_documents,
    ".md": _extract_text_documents,
    ".markdown": _extract_text_documents,
    ".rst": _extract_text_documents,
    ".xml": _extract_text_documents,
    ".yaml": _extract_text_documents,
    ".yml": _extract_text_documents,
    ".log": _extract_text_documents,
}


def extract_documents(filename: str, extension: str, data: bytes) -> list[LangChainDocument]:
    """Extract LangChain Document objects according to the validated file extension."""
    ext = extension.lower()
    extractor = _EXTRACTORS.get(ext)
    if extractor is None:
        raise UnsupportedFileTypeError(extension)
    return extractor(filename, ext, data)


def split_documents(
    documents: list[LangChainDocument],
    *,
    chunk_size: int | None = None,
    chunk_overlap: int | None = None,
) -> list[LangChainDocument]:
    """Split documents into overlapping text chunks with RecursiveCharacterTextSplitter."""
    splitter = RecursiveCharacterTextSplitter(
        chunk_size=chunk_size if chunk_size is not None else settings.chunk_size,
        chunk_overlap=chunk_overlap if chunk_overlap is not None else settings.chunk_overlap,
    )
    chunks = splitter.split_documents(documents)
    non_empty = [chunk for chunk in chunks if chunk.page_content.strip()]
    if not non_empty:
        raise InvalidDocumentError("Document produced no non-empty text chunks.")
    return non_empty


def build_configured_embeddings() -> Embeddings:
    """Create the active embeddings client (Gemini or OpenAI) after verifying credentials."""
    try:
        return build_embeddings()
    except ProviderConfigurationError as exc:
        raise EmbeddingConfigurationError(str(exc)) from exc


def _estimate_tokens(text: str) -> int:
    """Conservatively estimate token count (~3 chars/token) for batch budgeting."""
    return max(1, (len(text) + 2) // 3)


def _build_embedding_batches(
    texts: Sequence[str],
    *,
    max_chunks: int = _EMBED_BATCH_MAX_CHUNKS,
    max_tokens: int = _EMBED_BATCH_MAX_TOKENS,
) -> list[list[str]]:
    """Split chunk texts into token- and count-bounded batches."""
    batches: list[list[str]] = []
    current_batch: list[str] = []
    current_tokens = 0

    for text in texts:
        est_tokens = _estimate_tokens(text)
        would_exceed = current_batch and (
            len(current_batch) >= max_chunks or current_tokens + est_tokens > max_tokens
        )
        if would_exceed:
            batches.append(current_batch)
            current_batch = []
            current_tokens = 0
        current_batch.append(text)
        current_tokens += est_tokens

    if current_batch:
        batches.append(current_batch)
    return batches


def _is_retryable_rate_limit(status_code: int, message: str) -> bool:
    """Return True for transient per-minute rate limits, False for exhausted/daily quotas."""
    if status_code != 429:
        return False
    return not _PERMANENT_QUOTA_RE.search(message)


def _parse_retry_delay(message: str, attempt: int) -> float:
    """Parse provider retry-in seconds or compute bounded exponential backoff."""
    match = _RETRY_DELAY_RE.search(message)
    if match:
        parsed = float(match.group(1)) + 1.5
        return min(70.0, max(5.0, parsed))
    return min(60.0, 15.0 * (attempt + 1))


async def generate_embeddings(
    chunks: list[LangChainDocument],
    embeddings_client: Embeddings | None = None,
    *,
    sleep_fn: Callable[[float], Awaitable[None]] = asyncio.sleep,
) -> list[list[float]]:
    """Generate vector embeddings using token-aware batches and TPM rate-limit backoff."""
    client = embeddings_client or build_configured_embeddings()
    texts = [chunk.page_content for chunk in chunks]
    batches = _build_embedding_batches(texts)
    vectors: list[list[float]] = []

    for batch_idx, batch in enumerate(batches, start=1):
        batch_vectors: list[list[float]] | None = None
        for attempt in range(_EMBED_MAX_RETRIES_PER_BATCH + 1):
            try:
                batch_vectors = await client.aembed_documents(batch)
                break
            except IngestionError:
                raise
            except Exception as exc:
                message, status_code = format_provider_error(exc, operation="Embedding generation")
                if attempt < _EMBED_MAX_RETRIES_PER_BATCH and _is_retryable_rate_limit(
                    status_code, message
                ):
                    delay = _parse_retry_delay(message, attempt)
                    logger.info(
                        "Embedding TPM limit on batch %d/%d; retrying in %.1fs (attempt %d/%d)",
                        batch_idx,
                        len(batches),
                        delay,
                        attempt + 1,
                        _EMBED_MAX_RETRIES_PER_BATCH,
                    )
                    await sleep_fn(delay)
                    continue
                logger.warning("Embedding generation failed (%s)", type(exc).__name__)
                raise EmbeddingGenerationError(message, status_code=status_code) from exc

        if batch_vectors is None or len(batch_vectors) != len(batch):
            raise EmbeddingGenerationError("Embedding count did not match chunk count.")
        vectors.extend(batch_vectors)

    if len(vectors) != len(chunks):
        raise EmbeddingGenerationError("Embedding count did not match chunk count.")

    expected_dim = settings.embedding_dimensions
    if vectors and len(vectors[0]) != expected_dim:
        raise EmbeddingGenerationError(
            f"Expected {expected_dim}-dimensional embeddings, got {len(vectors[0])}."
        )

    return vectors


async def ingest_file(
    db: AsyncSession,
    *,
    filename: str | None,
    content_type: str | None,
    data: bytes,
    workspace_id: str | None = None,
    embeddings_client: Embeddings | None = None,
) -> Document:
    """Extract, split, embed, and persist an uploaded document and its vector chunks."""
    safe_name, extension = validate_upload_metadata(filename, len(data))

    doc_metadata: dict[str, Any] = {
        "filename": safe_name,
        "file_type": extension,
    }
    normalized_content_type = _CANONICAL_CONTENT_TYPES.get(
        extension,
        (content_type or "application/octet-stream").strip(),
    )
    document = Document(
        workspace_id=workspace_id,
        filename=safe_name,
        content_type=normalized_content_type,
        file_size_bytes=len(data),
        status=DocumentStatus.PROCESSING.value,
        source_metadata=doc_metadata,
    )
    db.add(document)
    await db.flush()

    try:
        raw_docs = extract_documents(safe_name, extension, data)
        chunks = split_documents(raw_docs)
        vectors = await generate_embeddings(chunks, embeddings_client=embeddings_client)

        if extension == ".pdf":
            doc_metadata = {**doc_metadata, "page_count": len(raw_docs)}
        elif extension == ".pptx":
            doc_metadata = {**doc_metadata, "slide_count": len(raw_docs)}
        elif extension == ".xlsx":
            doc_metadata = {**doc_metadata, "sheet_count": len(raw_docs)}

        chunk_records = [
            DocumentChunk(
                document_id=document.id,
                chunk_index=index,
                content=chunk.page_content,
                embedding=vector,
                source_metadata={
                    **chunk.metadata,
                    "chunk_index": index,
                    "document_id": str(document.id),
                },
            )
            for index, (chunk, vector) in enumerate(zip(chunks, vectors, strict=True))
        ]
        db.add_all(chunk_records)
        document.status = DocumentStatus.INDEXED.value
        document.chunk_count = len(chunk_records)
        document.source_metadata = doc_metadata
        document.error_message = None

        await db.commit()
        await db.refresh(document)
        logger.info(
            "Indexed document %s (%s) into %d chunks",
            document.id,
            safe_name,
            len(chunk_records),
        )
        return document
    except IngestionError as exc:
        document.status = DocumentStatus.FAILED.value
        document.error_message = str(exc)
        await db.commit()
        raise
    except Exception as exc:
        logger.warning("Unexpected error indexing %s (%s)", safe_name, type(exc).__name__)
        await db.rollback()
        raise IngestionError(
            "Unexpected database error while indexing document.",
            status_code=500,
        ) from exc


async def list_documents(
    db: AsyncSession,
    *,
    limit: int = 50,
    offset: int = 0,
    workspace_id: str,
    include_ids: Sequence[uuid.UUID] | None = None,
) -> tuple[list[Document], int]:
    """Return uploaded documents for a workspace ordered newest-first along with total count."""
    if not workspace_id or not workspace_id.strip():
        raise ValueError("workspace_id is required.")
    scope_filter = Document.workspace_id == workspace_id
    if include_ids:
        scope_filter = scope_filter & Document.id.in_(include_ids)
    count_stmt = select(func.count(Document.id)).where(scope_filter)
    docs_stmt = select(Document).where(scope_filter)

    total_result = await db.execute(count_stmt)
    total = int(total_result.scalar_one())

    docs_result = await db.execute(
        docs_stmt.order_by(Document.uploaded_at.desc()).offset(offset).limit(limit)
    )
    return list(docs_result.scalars().all()), total


async def delete_document(
    db: AsyncSession,
    document_id: uuid.UUID,
    *,
    workspace_id: str,
) -> bool:
    """Delete a single uploaded document and its vector chunks. Returns True if found."""
    if not workspace_id or not workspace_id.strip():
        raise ValueError("workspace_id is required.")
    doc = await db.get(Document, document_id)
    if doc is None or doc.workspace_id != workspace_id:
        return False

    await db.execute(delete(DocumentChunk).where(DocumentChunk.document_id == document_id))
    await db.execute(delete(Document).where(Document.id == document_id))
    await db.commit()
    logger.info("Deleted document %s (%s)", document_id, doc.filename)
    return True


async def clear_documents(
    db: AsyncSession,
    *,
    workspace_id: str,
) -> int:
    """Delete uploaded documents for the given workspace, returning count."""
    if not workspace_id or not workspace_id.strip():
        raise ValueError("workspace_id is required.")
    doc_ids_result = await db.execute(
        select(Document.id).where(Document.workspace_id == workspace_id)
    )
    doc_ids = list(doc_ids_result.scalars().all())
    total = len(doc_ids)
    if total > 0:
        await db.execute(delete(DocumentChunk).where(DocumentChunk.document_id.in_(doc_ids)))
        await db.execute(delete(Document).where(Document.id.in_(doc_ids)))
    await db.commit()
    logger.info("Cleared uploaded documents (%d removed)", total)
    return total
