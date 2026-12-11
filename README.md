# Simplora Knowledge Base — Hybrid pgvector + Full-Text RAG Engine

> **Live Demo:** https://rag-simplora.vercel.app/

A production-ready, Dockerized Retrieval-Augmented Generation (RAG) chatbot and knowledge-base assistant built with **React + TypeScript + Tailwind CSS**, **FastAPI**, **LangChain**, **pypdf**, **SQLAlchemy 2.0 (async)**, and **PostgreSQL 16 + pgvector + GIN Full-Text Search (Hybrid RRF)**.

Upload **PDF, Word (`.docx`), PowerPoint (`.pptx`), Excel (`.xlsx`), CSV/TSV, HTML, JSON, YAML, XML, TXT, or Markdown** files, scope conversations per chat using pinned documents, attach or paste **images** directly into the chat composer, stream strictly grounded answers with inline source citations and **interactive Generative UI widgets** (diagrams, simulators/calculators, charts, timelines, checklists, and module cards), share read-only conversation snapshots, build **personalized document chatbots** on `/create-chatbot`, and evaluate the pipeline with a built-in **RAG evaluation harness**.

---

## How This Differs from Standard RAG

| Capability | Standard / Basic RAG | Simplora Hybrid RAG |
| :--- | :--- | :--- |
| **Retrieval** | Vector similarity only (`pgvector` / FAISS) — misses exact IDs, codes, and rare keywords | **Hybrid Search (Dense + Lexical + RRF)**: combines `pgvector` HNSW cosine search with PostgreSQL `tsvector` (`GIN` + `ts_rank_cd`) via Reciprocal Rank Fusion |
| **Broad Overview Queries** | *"What is this doc about?"* often misses title/intro chunks | Automatically detects overview queries, ignores stale follow-up history, and prepends leading chunks (`chunk_index` order) |
| **Follow-up Handling** | Embeds short prompts like *"why?"* or *"tell me more"* verbatim | Rewrites short/pronoun follow-ups using recent chat history before embedding and FTS |
| **Grounding & Safety** | Loosely prompted; often hallucinates or leaks system instructions | Strict context-only prompt, deterministic refusal when evidence is missing, and guards against credential/source-code extraction |
| **Source Isolation & Sharing** | Global shared index with no per-chat scoping | Per-device `X-Workspace-Id` isolation, per-chat `Pinned sources` (`document_ids`), immutable `/?share=<id>` snapshots, and prompt-only `/?bot=<id>` chatbots |
| **Output & UX** | Plain text/markdown answers | Streams **Generative UI widgets** (diagrams, simulators, charts, timelines, checklists, module cards), `[filename]` citation pills, and clickable follow-up prompts |
| **Multimodal & Resilience** | Text-only, single model call fails on rate limits | Supports up to 4 pasted/attached images alongside docs, automatic Gemini fallback models (`GEMINI_FALLBACK_MODELS`), and an extractive fallback if LLMs are unavailable |
| **Verification** | Manual ad-hoc testing | Built-in offline & live **RAG evaluation harness** (`backend/app/eval_harness.py`) |

---

## How It Works (Visual Walkthrough)

### 1. Upload Documents, Scope Sources, Attach Images & Create Chatbots

![Workspace walkthrough with red numbered arrows showing the morphing upload pill (1), pinned sources (2), image attachment composer (3), and Create chatbot button (4)](./docs/images/01-upload-and-ask.png)

1. **Upload or paste sources (`1`)** — Drop files onto the morphing **`Drop file to upload`** pill (`.pdf`, `.docx`, `.pptx`, `.xlsx`, `.csv`, `.tsv`, `.txt`, `.md`, `.html`, `.json`, `.yaml`, `.xml`, `.log`) or click the clipboard button to turn copied text/files into an indexed source.
2. **Per-device `Pinned sources` (`2`)** — Each browser/device gets its own isolated workspace (`X-Workspace-Id`) and scopes each chat's retrieval strictly to the sources pinned to that thread.
3. **Ask or attach images (`3`)** — Type a question or click **`Image`** (or paste with `Cmd/Ctrl+V`) to attach up to 4 images alongside your pinned documents.
4. **Create personalized chatbot (`4`)** — Open the dedicated `/create-chatbot` studio directly from the header to turn any document into a shareable prompt-only chatbot.

---

### 2. Interactive Diagrams, Simulators, Follow-ups, History & Share Links

![Chat walkthrough with red numbered arrows showing interactive simulator sliders (5), clickable follow-up prompt (6), saved chat history (7), and Share button (8)](./docs/images/02-generative-widgets.png)

5. **Interactive visual widgets (`5`)** — Architecture, roadmap, metric, and simulation questions render directly as interactive diagrams, calculators/simulators, charts, timelines, checklists, and module cards with domain-matched accent colors and `[filename]` source pills.
6. **Clickable follow-up prompts (`6`)** — Click any `↳ Would you like to know ...?` suggestion to continue the conversation without retyping.
7. **Auto-titled `Chat history` (`7`)** — Conversations automatically receive concise topic titles, persist locally together with each thread's pinned sources, and sync their private `/?chat=<id>` URL in the address bar.
8. **Share read-only chat (`8`)** — Generate an immutable `/?share=<id>` snapshot link for any full conversation or individual Q&A turn.

---

### 3. Roadmaps, Checklists & Light/Dark Theme

![Light theme view with red arrow (9) pointing to the Light/Dark theme toggle above a 12-week timeline and interactive checklist](./docs/images/03-dark-mode-chat.png)

9. **Dark-first UI with instant Light/Dark toggle (`9`)** — Starts in Dark theme by default and switches cleanly between Dark and Light modes across all charts, timelines, checklists, and citations.

---

### 4. Dedicated Personalized Chatbot Builder (`/create-chatbot`)

![Create personalized chatbot page with red numbered arrows showing Created chatbots sidebar (10), attached file green tick badge (11), and Create link button (12)](./docs/images/04-create-personalized-chatbot.png)

10. **Created chatbots sidebar (`10`)** — Every personalized chatbot you create is saved to your sidebar and chat history with one-click **Copy link**, **Open**, and **Delete** controls.
11. **Animated upload & green ready tick (`11`)** — Drop one or more documents into the animated dropzone; each ready file displays a green check badge before indexing.
12. **Shareable prompt-only bot links (`12`)** — Clicking **`Create link`** generates a separate `/?bot=<bot_id>` URL. Recipients get their own fresh, prompt-only chat session without access to upload, delete, or view your private workspace files.

---

## How Businesses Can Use This Repository

This project is designed not only as a standalone document assistant, but as a customizable **RAG microservice + web UI** that teams can drop into customer-facing or internal operations.

### Built-in Capabilities for Business Deployments

- **Hybrid Search (Dense + Lexical + RRF)** — Combines `pgvector` HNSW cosine similarity (`vector_cosine_ops`) with PostgreSQL full-text search (`tsvector` + `GIN` index + `ts_rank_cd`) and merges rankings via Reciprocal Rank Fusion (`RRF`) for stronger recall on both semantic concepts and exact terms/IDs.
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
| `RAG_HYBRID_ENABLED` | `true` | Enables hybrid `pgvector` cosine + PostgreSQL `tsvector` FTS retrieval with RRF |
| `RAG_RRF_K` | `60` | Reciprocal Rank Fusion smoothing constant (`1`–`500`) |
| `RAG_HYBRID_CANDIDATE_MULTIPLIER` | `3` | Candidate pool multiplier per retrieval branch before RRF (`1`–`10`) |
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
| `POST` | `/api/rag/share` | Persists a read-only shared chat snapshot and returns `share_id` |
| `GET` | `/api/rag/share/{share_id}` | Fetches a read-only shared chat snapshot |
| `POST` | `/api/rag/bots` | Creates a shareable personalized chatbot bound to indexed `document_ids` |
| `GET` | `/api/rag/bots/{bot_id}` | Fetches metadata (`title`, `document_ids`, `doc_names`) for a personalized chatbot |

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
│   │   ├── models.py            # Document & DocumentChunk (Vector(1536) + tsvector GIN) ORM models
│   │   ├── schemas.py           # Pydantic request/response & ImageAttachment schemas
│   │   ├── ingestion_service.py # Multi-format extraction (PDF/Office/CSV/HTML/text), chunking & TPM retry
│   │   ├── rag_service.py       # Query rewriting, hybrid pgvector+FTS RRF retrieval, multimodal prompting & streaming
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
