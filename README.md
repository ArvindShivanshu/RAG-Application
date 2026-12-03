# RAG Application Backend

A clean, Dockerized backend for a Retrieval-Augmented Generation (RAG) application built with **FastAPI**, **Uvicorn**, **SQLAlchemy 2.0 (async)**, **LangChain**, **pypdf**, **Pydantic Settings**, and **PostgreSQL 16 + pgvector**.

## Project Structure

```text
.
├── .env.example                 # Environment variable template (safe to commit)
├── .gitignore                   # Ignores .env, secrets, caches, and local artifacts
├── docker-compose.yml           # Orchestrates PostgreSQL 16 (pgvector) + FastAPI backend
├── pyproject.toml               # Pytest and Ruff configuration
├── docker/
│   └── init/
│       └── 01-enable-pgvector.sql
└── backend/
    ├── .dockerignore
    ├── Dockerfile               # Python 3.11 FastAPI + Uvicorn container
    ├── requirements.txt
    ├── app/
    │   ├── __init__.py
    │   ├── config.py            # Pydantic settings (DATABASE_URL, OPENAI_API_KEY)
    │   ├── database.py          # Async SQLAlchemy engine, pgvector init, schema creation
    │   ├── models.py            # Document & DocumentChunk (Vector(1536)) ORM models
    │   ├── schemas.py           # Pydantic API response models
    │   ├── ingestion_service.py # .pdf/.txt/.md extraction, chunking & OpenAI embeddings
    │   ├── rag_service.py       # Query embedding, pgvector top-4 search & grounded QA
    │   ├── routers/
    │   │   ├── __init__.py
    │   │   ├── ingestion.py     # POST /api/ingest/upload & GET /api/ingest/documents
    │   │   └── rag.py           # POST /api/rag/query
    │   └── main.py              # FastAPI app, router registration & health check (GET /)
    └── tests/
        ├── test_config.py
        ├── test_database.py
        ├── test_ingestion.py
        ├── test_main.py
        └── test_rag.py
```

## Quick Start (Docker Compose)

1. **Create your local `.env` file** (ignored by Git and Docker):

   ```bash
   cp .env.example .env
   ```

   Update `.env` with your `OPENAI_API_KEY` and (optionally) custom PostgreSQL credentials.

2. **Start PostgreSQL 16 + pgvector and the FastAPI backend**:

   ```bash
   docker compose up --build
   ```

   - `db` runs `pgvector/pgvector:pg16` with persistent storage (`postgres_data` volume), exposes port `5432`, and runs `pg_isready` health checks.
   - `backend` waits for `db` to become healthy (`condition: service_healthy`), enables `CREATE EXTENSION IF NOT EXISTS vector`, creates the `documents` and `document_chunks` tables on startup, and serves FastAPI via Uvicorn on port `8000`.

3. **Verify endpoints**:

   ```bash
   # Root health check
   curl http://localhost:8000/

   # Upload and index a document (.pdf, .txt, or .md)
   curl -X POST http://localhost:8000/api/ingest/upload \
     -F "file=@./path/to/document.pdf"

   # List uploaded documents and indexing status
   curl http://localhost:8000/api/ingest/documents

   # Ask a question against indexed documents
   curl -X POST http://localhost:8000/api/rag/query \
     -H "Content-Type: application/json" \
     -d '{"question": "What does the uploaded guide say about pgvector?"}'
   ```

   Interactive API docs are available at `http://localhost:8000/docs`.

## Running Tests & Linting Locally

```bash
pytest
ruff check .
```

## Security Notes

- **Never commit `.env` or real API keys.** `.gitignore` and `backend/.dockerignore` explicitly exclude `.env`, `.env.*` (except `.env.example`), key/certificate files, and local caches.
- `config.py` stores `DATABASE_URL` and `OPENAI_API_KEY` as `SecretStr` and masks database passwords in logs via `masked_database_url`.
