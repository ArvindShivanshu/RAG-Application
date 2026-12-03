# RAG Application

A clean, Dockerized full-stack Retrieval-Augmented Generation (RAG) application built with **React + Vite + Tailwind CSS**, **FastAPI**, **LangChain**, **pypdf**, **SQLAlchemy 2.0 (async)**, and **PostgreSQL 16 + pgvector**.

## Project Structure

```text
.
├── .env.example                 # Environment variable template (safe to commit)
├── .gitignore                   # Ignores .env, secrets, node_modules, caches, and build artifacts
├── docker-compose.yml           # Orchestrates PostgreSQL 16 (pgvector), FastAPI, and Vite frontend
├── pyproject.toml               # Pytest and Ruff configuration
├── docker/
│   └── init/
│       └── 01-enable-pgvector.sql
├── backend/
│   ├── .dockerignore
│   ├── Dockerfile               # Python 3.11 FastAPI + Uvicorn container (port 8000)
│   ├── requirements.txt
│   ├── app/
│   │   ├── __init__.py
│   │   ├── ai_provider.py       # Gemini / OpenAI embedding & chat client factories
│   │   ├── config.py            # Pydantic settings (DATABASE_URL, GEMINI_API_KEY, CORS)
│   │   ├── database.py          # Async SQLAlchemy engine, pgvector init, schema creation
│   │   ├── models.py            # Document & DocumentChunk (Vector(1536)) ORM models
│   │   ├── schemas.py           # Pydantic API request/response models
│   │   ├── ingestion_service.py # .pdf/.txt/.md extraction, chunking & vector embeddings
│   │   ├── rag_service.py       # Query embedding, pgvector top-4 search & grounded QA
│   │   ├── routers/
│   │   │   ├── __init__.py
│   │   │   ├── ingestion.py     # POST /api/ingest/upload & GET /api/ingest/documents
│   │   │   └── rag.py           # POST /api/rag/query & POST /api/rag/stream (SSE)
│   │   └── main.py              # FastAPI app, CORS, router registration & health check
│   └── tests/
│       ├── test_ai_provider.py
│       ├── test_config.py
│       ├── test_database.py
│       ├── test_ingestion.py
│       ├── test_main.py
│       └── test_rag.py
└── frontend/
    ├── .dockerignore
    ├── Dockerfile               # Node 22 + Vite dev server container (port 5173)
    ├── index.html
    ├── package.json
    ├── tsconfig.json
    ├── vite.config.ts           # Proxies /api to FastAPI (localhost:8000 or backend:8000)
    └── src/
        ├── api/client.ts        # Axios + SSE streaming API client
        ├── components/          # Sidebar, chat panel, citations, and animated UI primitives
        ├── types/rag.ts
        ├── App.tsx
        └── main.tsx
```

## Quick Start (Docker Compose)

1. **Create your local `.env` file** (ignored by Git and Docker):

   ```bash
   cp .env.example .env
   ```

   Get a free Google AI Studio API key at https://aistudio.google.com/apikey and set `GEMINI_API_KEY` in `.env` (or set `LLM_PROVIDER=openai` with `OPENAI_API_KEY`).

2. **Start the full stack (`db`, `backend`, `frontend`)**:

   ```bash
   docker compose up --build
   ```

   - **Frontend UI**: http://localhost:5173
   - **Backend API & Swagger Docs**: http://localhost:8000/docs
   - **PostgreSQL 16 + pgvector**: `localhost:5432`

3. **Verify API endpoints directly** (optional):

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

## Local Checks

```bash
# Backend tests & lint
pytest
ruff check .

# Frontend TypeScript & production build check
cd frontend && npm run build
```

## Security Notes

- **Never commit `.env` or real API keys.** `.gitignore`, `backend/.dockerignore`, and `frontend/.dockerignore` explicitly exclude `.env`, `.env.*` (except `.env.example`), key/certificate files, `node_modules`, and local caches.
- `config.py` stores `DATABASE_URL` and `OPENAI_API_KEY` as `SecretStr` and masks database passwords in logs via `masked_database_url`.
