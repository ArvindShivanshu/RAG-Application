# pgvector RAG Engine

A production-ready, Dockerized Retrieval-Augmented Generation (RAG) chatbot and knowledge-base assistant built with **React + TypeScript + Tailwind CSS**, **FastAPI**, **LangChain**, **pypdf**, **SQLAlchemy 2.0 (async)**, and **PostgreSQL 16 + pgvector**.

Upload **PDF, Word (`.docx`), PowerPoint (`.pptx`), Excel (`.xlsx`), CSV/TSV, HTML, JSON, YAML, XML, TXT, or Markdown** files, scope conversations per chat using pinned documents, attach or paste **images** directly into the chat composer, stream strictly grounded answers with inline source citations and **interactive Generative UI widgets** (diagrams, simulators/calculators, charts, timelines, checklists, and module cards), and evaluate the pipeline with a built-in **RAG evaluation harness**.

---

## Visual Walkthrough & User Guide

### Part 1: Morphing Upload Pill, Resizable Sidebar & Multimodal Chat

![Workspace walkthrough showing the Knowledge Base hero header, morphing upload pill, and image-enabled chat composer](./docs/images/01-upload-and-ask.png)

1. **Drop, upload, or paste sources** — Drag-and-drop or click the morphing **`Drop file to upload`** pill (supports `.pdf`, `.docx`, `.pptx`, `.xlsx`, `.csv`, `.tsv`, `.txt`, `.md`, `.markdown`, `.rst`, `.html`, `.htm`, `.json`, `.xml`, `.yaml`, `.yml`, `.log`, up to `25 MB` each), or click the clipboard button to turn copied text or files into an indexed source.
2. **Attach or paste images in chat** — Click **`Image`** or paste (`Cmd/Ctrl+V`) up to 4 images (`PNG`, `JPG`, `WEBP`, `GIF`) directly into the chat composer to analyze screenshots or diagrams alongside your pinned documents.
3. **Resizable `Knowledge Base` sidebar & chat-scoped `Pinned sources`** — Drag the sidebar divider to resize, search sources or chats, collapse the sidebar, and scope each chat's retrieval via its pinned `document_ids`.

---

### Part 2: Interactive Generative UI Widgets, Citations & Follow-ups

![Chat walkthrough showing interactive architecture diagram, domain-themed disruption simulator, and clickable follow-up prompts](./docs/images/02-generative-widgets.png)

4. **Interactive Generative UI widgets** — When answering architecture, roadmap, metric, or simulation questions, the assistant emits structured blocks (`diagram`, `calculator`, `chart`, `timeline`, `checklist`, `cards`) rendered as native light/dark interactive React components with domain-matched accent colors.
5. **Inline source attribution (`[filename]`) & natural out-of-scope handling** — Grounded answers cite exact filenames beside supported facts; unrelated, credential, or conversational queries receive natural, context-aware responses without hallucinated citations.
6. **Clickable suggested follow-ups (`↳ Would you like to know ...?`) & auto-titled history** — Click any follow-up pill to continue the thread, with sessions and pinned documents saved in `localStorage`.

### Part 3: Dark Mode, Roadmaps & Checklists

![Dark theme view rendering a 12-week Gantt timeline and interactive launch checklist](./docs/images/03-dark-mode-chat.png)

All charts, timelines, checklists, diagrams, and citation pills adapt seamlessly between Light and Dark themes and mobile/desktop viewports.

---

## How Businesses Can Use This Repository

This project is designed not only as a standalone document assistant, but as a customizable **RAG microservice + web UI** that teams can drop into customer-facing or internal operations.

### Built-in Capabilities for Business Deployments

- **Strict Grounding (Low Hallucination Risk)** — The RAG system prompt (`RAG_SYSTEM_PROMPT` in `backend/app/rag_service.py`) constrains answers to retrieved context chunks, refuses out-of-scope queries with a deterministic fallback message, and tracks exact contributing chunks and similarity scores.
- **Scoped Knowledge Isolation (`document_ids`)** — Both `/api/rag/query` and `/api/rag/stream` accept an optional `document_ids` array. One PostgreSQL + pgvector instance can safely power multiple teams, product tiers, or customer workspaces by filtering vector search per `document_ids`.
- **White-Label API & Live Streaming** — Existing websites, CRM sidebars, Slack/Teams bots, or mobile apps can call `POST /api/rag/stream` (SSE) or `POST /api/rag/query` (JSON) directly while keeping `GEMINI_API_KEY` / `OPENAI_API_KEY` strictly on the backend.
- **Cost & Rate-Limit Resilience** — Runs on Google Gemini's free tier out of the box (`gemini-embedding-001` + `gemini-3.5-flash-lite`), includes automatic fallback models (`GEMINI_FALLBACK_MODELS`), batches embeddings safely for token-per-minute (TPM) limits with retry-delay backoff, and switches to OpenAI with a single `.env` flag (`LLM_PROVIDER=openai`).

### Example Business Use Cases

| Department / Use Case | Documents to Index | Integration Pattern | Business Value |
| :--- | :--- | :--- | :--- |
| **Customer Support & Helpdesk** | SLA playbooks, product FAQs, refund policies, release notes | Embed `/api/rag/stream` in a help-center widget or support agent console scoped to published help docs | Faster ticket resolution, consistent policy answers, visible source links for agent verification |
| **HR & Employee Onboarding** | Employee handbooks, benefits guides, IT setup SOPs | Deploy internally behind company SSO/VPN with department document packs pinned by default | Cuts repetitive Slack/email questions for People Ops & IT teams |
| **Sales Enablement & RFP Desk** | Product pitch decks, pricing sheets, security & compliance briefs | Pin account-specific PDFs + security briefs into a deal chat to generate comparison tables and answers | Speeds up RFP responses and ensures reps quote accurate SLA/security terms |
| **Legal, Finance & Ops Compliance** | Vendor contracts, audit checklists, expense policies | Run behind internal reverse proxy; query specific contract UUIDs via `document_ids` | Verifiable source attribution and rapid policy lookup across long PDFs |
| **Field Service & Engineering** | Equipment manuals, runbooks, architecture RFCs (`.md`/`.pdf`) | Use Markdown table + code formatting to summarize procedures and recovery steps | Instant lookup of troubleshooting steps during incidents |

### Integrating Into Your Own Product or Portal

1. **Upload product or policy documents from your CMS / CI pipeline**:

   ```bash
   curl -X POST https://your-rag-api.example.com/api/ingest/upload \
     -F "file=@./docs/customer-sla-handbook.pdf"
   # Returns JSON containing the indexed document "id"
   ```

2. **Query scoped strictly to those document IDs from your app backend or widget**:

   ```ts
   const response = await fetch("https://your-rag-api.example.com/api/rag/stream", {
     method: "POST",
     headers: { "Content-Type": "application/json" },
     body: JSON.stringify({
       question: "What is the Sev-1 Enterprise response SLA?",
       document_ids: ["<uuid-of-customer-sla-handbook>"],
       chat_history: [],
     }),
   });
   // Consume SSE events: "status" -> "context" -> "token" -> "done"
   ```

3. **Production Deployment Checklist for Teams**:
   - **Authentication & Multi-Tenancy**: Put FastAPI behind your API gateway / auth middleware (e.g., JWT verification) and enforce per-tenant `document_ids` ownership before forwarding requests.
   - **CORS Lockdown**: Set `CORS_ORIGINS` in `.env` to your exact production web origins (instead of `http://localhost:5173`).
   - **Database Persistence**: Point `DATABASE_URL` to managed PostgreSQL 16+ with the `pgvector` extension enabled and automated backups configured.
   - **Model Quota Scaling**: Upgrade from free-tier AI Studio keys to a pay-as-you-go Gemini or OpenAI key when ingesting large PDF batches or serving concurrent users.
   - **Chunking & Retrieval Tuning**: Adjust `CHUNK_SIZE` (default `1000`), `CHUNK_OVERLAP` (default `200`), and `RAG_TOP_K` (default `6`) in `.env` based on whether your documents are dense tables or narrative prose.

---

## Quick Start (Docker Compose)

1. **Create your local `.env` file** (ignored by Git and Docker):

   ```bash
   cp .env.example .env
   ```

   Create a free Google AI Studio key at https://aistudio.google.com/apikey and set `GEMINI_API_KEY` inside `.env` (or set `LLM_PROVIDER=openai` with `OPENAI_API_KEY`).

2. **Start PostgreSQL (`pgvector`), FastAPI backend, and Vite frontend**:

   ```bash
   docker compose up -d --build
   ```

   - **Web UI**: http://localhost:5173
   - **API & Interactive Swagger Docs**: http://localhost:8000/docs
   - **PostgreSQL 16 + pgvector**: `localhost:5432`

3. **Check service health**:

   ```bash
   curl http://localhost:8000/api/health
   ```

### Deploy on Vercel (Services Preset)

The root [`vercel.json`](./vercel.json) configures both the Vite frontend (`frontend/`) and FastAPI backend (`backend/`) in a single Vercel Project using **Vercel Services**:

1. Import the repository on Vercel with **Root Directory `./`** and **Application Preset: `Services`**.
2. Provision an external PostgreSQL database with `pgvector` enabled (for example **Neon** or **Supabase** from Vercel Marketplace).
3. Add these **Environment Variables** in Vercel Project Settings:
   - `DATABASE_URL` (or `POSTGRES_URL` from Neon/Supabase — `postgresql://...`, `sslmode`, and pooler parameters are normalized automatically for `asyncpg`)
   - `GEMINI_API_KEY` (or set `LLM_PROVIDER=openai` with `OPENAI_API_KEY`)
4. Deploy. Note that Vercel serverless request bodies are capped at **4.5 MB**; larger files (`> 4.5 MB`) require running the Docker Compose or container backend directly.

---

## Configuration Reference

All settings are loaded from `.env` via `backend/app/config.py`:

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `LLM_PROVIDER` | `gemini` | Active AI provider (`gemini` or `openai`) |
| `GEMINI_API_KEY` | — | Google AI Studio API key (`GOOGLE_API_KEY` alias also supported) |
| `GEMINI_EMBEDDING_MODEL` | `gemini-embedding-001` | Embedding model for ingestion and search |
| `GEMINI_CHAT_MODEL` | `gemini-3.5-flash-lite` | Primary Gemini chat model |
| `GEMINI_FALLBACK_MODELS` | `gemini-3.5-flash,gemini-3.8-flash,gemini-3.6-flash` | Comma-separated fallback models used automatically on transient/quota errors |
| `OPENAI_API_KEY` | — | OpenAI key (required when `LLM_PROVIDER=openai`) |
| `EMBEDDING_DIMENSIONS` | `1536` | Vector dimension stored in `document_chunks.embedding` (`pgvector`) |
| `RAG_TOP_K` | `6` | Maximum chunks retrieved per query (`1`–`20`) |
| `CHUNK_SIZE` / `CHUNK_OVERLAP` | `1000` / `200` | Text splitter window and overlap in characters |
| `MAX_UPLOAD_SIZE_MB` | `25` | Maximum upload file size per document (`1`–`200` MB) |
| `CORS_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Allowed frontend origins |
| `DATABASE_URL` | `postgresql+asyncpg://postgres:postgres@db:5432/rag_db` | Async PostgreSQL connection string (`db` inside Docker, `localhost` on host) |

---

## API Endpoints

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` (and `/`) | Service health, PostgreSQL + `pgvector` version, active provider configuration status |
| `POST` | `/api/ingest/upload` | Multipart file upload (`.pdf`, `.docx`, `.pptx`, `.xlsx`, `.csv`, `.tsv`, `.html`, `.json`, `.yaml`, `.xml`, `.txt`, `.md`, `.rst`, `.log`); extracts text/tables, chunks, embeds, stores vectors |
| `GET` | `/api/ingest/documents` | Lists uploaded documents (`limit`, `offset`, `status`, `chunk_count`, metadata) |
| `DELETE` | `/api/ingest/documents/{document_id}` | Deletes a single document and cascades chunk deletion |
| `DELETE` | `/api/ingest/documents` | Clears all documents and chunks from PostgreSQL |
| `POST` | `/api/rag/query` | Synchronous RAG Q&A returning `{ answer, sources, chunks }` |
| `POST` | `/api/rag/stream` | Streaming RAG Q&A via SSE (`status`, `context`, `token`, `done`, `error`) |
| `POST` | `/api/rag/title` | Generates a concise 3–5 word chat sidebar title from the first Q&A exchange |

---

## Project Structure

```text
.
├── .env.example                 # Environment variable template (safe to commit)
├── .gitignore                   # Excludes .env, secrets, node_modules, caches, and build outputs
├── docker-compose.yml           # Orchestrates PostgreSQL 16 (pgvector), FastAPI, and Vite frontend
├── vercel.json                  # Vercel Services multi-service config (Vite + FastAPI)
├── pyproject.toml               # Pytest and Ruff configuration
├── docs/
│   └── images/                  # Walkthrough & dark mode screenshots for documentation
├── docker/
│   └── init/
│       └── 01-enable-pgvector.sql
├── backend/
│   ├── .dockerignore
│   ├── Dockerfile               # Python 3.11 FastAPI + Uvicorn container (port 8000)
│   ├── requirements.txt
│   ├── app/
│   │   ├── __init__.py
│   │   ├── ai_provider.py       # Gemini / OpenAI client factories, fallback & error sanitization
│   │   ├── config.py            # Typed Pydantic settings
│   │   ├── database.py          # Async SQLAlchemy engine, pgvector extension & schema setup
│   │   ├── eval_harness.py      # Offline & live RAG evaluation and regression CLI harness
│   │   ├── models.py            # Document & DocumentChunk (Vector(1536)) ORM models
│   │   ├── schemas.py           # Pydantic request/response & ImageAttachment schemas
│   │   ├── ingestion_service.py # Multi-format extraction (PDF/Office/CSV/HTML/text), chunking & TPM retry
│   │   ├── rag_service.py       # Query rewriting, pgvector retrieval, multimodal prompting & streaming
│   │   ├── openai_errors.py     # Shared error formatting helpers
│   │   ├── routers/
│   │   │   ├── __init__.py
│   │   │   ├── ingestion.py     # Upload, list, and delete document endpoints
│   │   │   └── rag.py           # Query, SSE stream, and chat title endpoints
│   │   └── main.py              # FastAPI app, CORS, lifecycle hooks & health routes
│   ├── evals/
│   │   └── cases.json           # Evaluation suite (retrieval, citations, widgets, refusals)
│   └── tests/
│       ├── test_ai_provider.py
│       ├── test_config.py
│       ├── test_database.py
│       ├── test_eval_harness.py
│       ├── test_ingestion.py
│       ├── test_main.py
│       └── test_rag.py
└── frontend/
    ├── .dockerignore
    ├── Dockerfile               # Node 22 + Vite dev server container (port 5173)
    ├── index.html
    ├── package.json
    ├── tsconfig.json
    ├── vite.config.ts           # Proxies /api to FastAPI (300s timeout for large PDF ingestion)
    └── src/
        ├── api/client.ts        # Axios + upload progress + SSE streaming API client
        ├── components/
        │   ├── ChatPanel.tsx          # Composer, image attach/paste, SSE stream & follow-ups
        │   ├── CitationPill.tsx       # Inline source hover/popover attribution pills
        │   ├── DocumentSidebar.tsx    # Resizable sidebar, search, pinned sources & history
        │   ├── FormattedAnswer.tsx    # Markdown tables, widgets, code blocks & KaTeX math
        │   ├── GenerativeWidgets.tsx  # Interactive diagram, calculator, chart, timeline, checklist, cards
        │   └── UploadDropPill.tsx     # Morphing upload progress & completion pill
        ├── types/rag.ts
        ├── index.css
        ├── App.tsx
        └── main.tsx
```

---

## Local Checks & RAG Evaluation Harness

```bash
# Backend unit & API tests + lint
cd backend && ../.venv/bin/pytest -q && ../.venv/bin/ruff check .

# RAG evaluation harness (offline deterministic suite or live DB/LLM)
cd backend && ../.venv/bin/python -m app.eval_harness --mode offline
cd backend && ../.venv/bin/python -m app.eval_harness --mode live --json-out eval_report.json

# Frontend TypeScript & Vite production build
cd frontend && npm run build
```

## Security Notes

- **Never commit `.env` or API keys.** `.gitignore`, `backend/.dockerignore`, and `frontend/.dockerignore` exclude `.env`, `.env.*` (except `.env.example`), keys, `node_modules`, and local caches.
- `backend/app/config.py` stores `DATABASE_URL`, `GEMINI_API_KEY`, and `OPENAI_API_KEY` as `SecretStr`, masks database passwords via `masked_database_url`, and scrubs credentials from provider error responses.
- All user-visible error messages are sanitized before returning HTTP responses or SSE events.
