# RAG Application Backend

A clean, Dockerized backend foundation for a Retrieval-Augmented Generation (RAG) application built with **FastAPI**, **Uvicorn**, **SQLAlchemy 2.0 (async)**, **Pydantic Settings**, and **PostgreSQL 16 + pgvector**.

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
    │   ├── database.py          # Async SQLAlchemy engine & pgvector startup init
    │   └── main.py              # FastAPI app + root health-check endpoint (GET /)
    └── tests/
        ├── test_config.py
        ├── test_database.py
        └── test_main.py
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
   - `backend` waits for `db` to become healthy (`condition: service_healthy`), automatically ensures `CREATE EXTENSION IF NOT EXISTS vector;` on startup, and serves FastAPI via Uvicorn on port `8000`.

3. **Verify the root health-check endpoint**:

   ```bash
   curl http://localhost:8000/
   ```

   Example response:

   ```json
   {
     "status": "ok",
     "service": "RAG Backend API",
     "environment": "development",
     "database": "connected",
     "pgvector_enabled": true,
     "pgvector_version": "0.8.0",
     "openai_configured": false
   }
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
