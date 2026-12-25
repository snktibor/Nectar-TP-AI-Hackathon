---
description: 'Backend standards for NECTAR TP FastAPI, ingest, rulesets, and audit pipeline work.'
applyTo: 'app/backend/**/*.py, app/backend/**/*.json, app/backend/requirements.txt'
---

# Backend Instructions — NECTAR TP

## Project Context
Transfer pricing documentation consistency auditor for PwC Hungary AI Hackathon 2026.
Multi-agent system analyzing Master File, Local File, contracts, invoices, and benchmark studies for contradictions, missing mandatory elements, and benchmark deviations.

## Tech Stack
- **Framework:** Python FastAPI (async)
- **Document parsing:** pypdf + lxml; LlamaParse optional later
- **Vector DB:** ChromaDB (local file-based) through the shared Chroma client factory
- **Embedding:** `paraphrase-multilingual-MiniLM-L12-v2` for uploaded-document and legal-knowledge retrieval
- **LLM:** Mock audit service is the safe local default; Claude-backed agents are opt-in with `NECTAR_USE_REAL_AGENTS=true` and a non-empty Anthropic key
- **Orchestration:** Custom sequential Python service (no LangGraph/CrewAI)

## Architecture
- `app/backend/` is the root for all backend code.
- Rulesets live in `app/backend/rulesets/*.json` and drive deterministic classification/planned scoring; `app/backend/rulesets/official_sources.json` is the pinned legal-source catalog for legal RAG indexing.
- The current ingest pipeline: Upload → Parse → Classify → Chunk → ChromaDB index → API response.
- Audit pipeline modes: mock staged reports by default; explicit real-agent mode runs Ingestion → Structure mapping → Consistency → Completeness → Benchmark → Risk scoring → API response.

## Rulesets (Deterministic Baseline)
These JSON rulesets MUST be used as the single source of truth for classification and scoring:
- `document_classification.json` — implemented document type identification (master_file, local_file, contract, invoice, benchmark, etc.), including strict confidence thresholding (low-confidence fallback to `other`) and filename overrides for generated/system reports
- `tp_method_classification.json` — planned TP method detection (CUP, RPM, CPM, TNMM, PSM)
- `severity_scoring.json` — planned finding severity levels (critical/high/medium/low)
- `nav_risk_categories.json` — planned NAV audit triggers and penalty categories
- `official_sources.json` — implemented pinned official legal-source catalog (metadata, hashes, aliases, section anchors)

## Engineering Rules
- Full type hints on all public interfaces. Pydantic models for all request/response DTOs.
- No `dict` or `Any` in public API contracts.
- Business logic in services, not route handlers.
- Classification confidence gating must be deterministic and strict; low-confidence required-type guesses must not pass readiness.
- Every finding MUST include a source reference (`doc_id:page:paragraph`).
- Every finding MUST include a severity level and confidence score.

### Security & Reliability Rules
- **CORS:** Explicit origin allowlist from settings; wildcard origins are refused at startup.
- **Error responses:** 500 errors must never expose internal exception class names or stack traces in API responses.
- **Rate limiting:** Protect upload (5/minute), ingest (3/minute), audit-start (2/minute), session delete (30/minute), and retrieval (60/minute) endpoints via slowapi. Limits count per client and endpoint, not per URL (`core/rate_limiter.py`). The 429 response uses the standard envelope (`RATE_LIMITED`) and `Retry-After`.
- **Session TTL:** Session files live in memory and their vectors in ChromaDB for 24 hours after the last upload. `services/store_cleanup.py` then wipes the deleted text, its full-text index entries and the vectors from the ChromaDB files, because Chroma only unlinks them. Every ingest also blanks the unused end of the new vector files, which Chroma fills with leftover memory. Both run in a child process (`services/store_worker.py`): never open the ChromaDB files with Python's `sqlite3` inside the server process, on Linux that damages the database. A run that fails is only logged and repeated by the retention run. The legal corpus has a store of its own (`legal/` in the ChromaDB folder), because wiping rewrites the whole store. `services/retention.py` purges both, and the audit reports held in memory, at startup and every 15 minutes; `DELETE /documents/{session_id}` removes them at once, after any running ingest of that session, together with audits started meanwhile. Files share a memory budget (`NECTAR_MAX_SESSION_STORE_BYTES`); uploads that do not fit are refused with 507 and never push out another session. Report files in `NECTAR_AUDIT_REPORT_DIR` are not purged.
- **Upload validation:** `services/upload_validation.py` sanitizes names and checks the real content (PDF signature, DOCX structure, decompression limits). Defaults: 50 MB per file, 10 files, 250 MB per request, enforced on streamed bodies too. A rejected batch stores nothing, and a file that cannot be read leaves its earlier version in place.
- **Isolated parsing:** `services/isolated_parser.py` extracts text in a child process without credentials, killed when the files of one request have used `NECTAR_PARSE_TIMEOUT_S` (120 s) together. A request is also limited to 2,000,000 characters of text, because indexing cannot be interrupted. Never parse an upload inside the server process.
- **Security headers:** `core/http_security.py` sets `nosniff`, `DENY` framing, `no-referrer`, and `no-store` on every response (legal-source files are public and may be cached). Validation errors never echo the rejected input.
- **Path traversal:** `load_from_datasets()` only compares the requested name with files that exist under `datasets/`; it never builds a path from user input.
- **Prompt injection:** Retrieved text is untrusted: it reaches the model inside `<untrusted_text>` blocks that it cannot close, file names included, and a model quote is kept only when it occurs verbatim in the cited chunk. The dispatcher enforces the 500-character query limit and the result cap itself; the tool schema is only a hint.
- **SSRF hardening:** `verify_tax_number()` accepts only `[A-Z]{2}` country codes and `[A-Z0-9+*]{2,14}` VAT numbers before building the VIES URL.
- **Audit runtime preconditions:** Real-agent mode must fail fast before background task scheduling when provider credentials are missing or blank.
- **Chroma telemetry:** Product telemetry is disabled by default for confidential local document processing.
- Ruff for linting and formatting. Auto-fix on save.
- Fail fast in development: no empty catch blocks, no silent error swallowing.

## Domain Model (Core DTOs)
- **Document** — uploaded file with classified type, page count, chunk list
- **Entity** — extracted organization with role, country, relationship
- **Transaction** — intercompany transaction with parties, type, period, amounts
- **Finding** — analysis result with ID, type, severity, source citations, financial impact
- **RiskReport** — aggregated score, risk level, ranked drivers, remediation list

## Chunk Model
Every text segment must carry: `doc_id`, `page`, `paragraph`, `section_heading`, `text`, `embedding_id`.
Source references are non-negotiable — unsourced findings are invalid.

## Security
- Treat all uploaded documents as confidential tax material.
- No document content in logs.
- Validate file type, size, and count on upload.
- Sanitized error responses only.
- CORS must use an explicit origin allowlist; wildcard origins are refused at startup.
- No credentials or tokens in code or logs.
- Explicit retention policy for uploaded documents.

## API Design
- RESTful endpoints under `/api/v1/`.
- Upload and ingest endpoints with multipart form data.
- Analysis trigger endpoint returning job ID.
- Polling or SSE endpoint for analysis progress.
- Results endpoint for completed audit reports.
- All responses use consistent envelope: `{success, data, error, meta}`.

## Current API Endpoints
- `GET /health` — health probe.
- `POST /api/v1/documents/upload` — simple document metadata upload.
- `GET /api/v1/documents/{session_id}` — session document listing.
- `GET /api/v1/documents/{session_id}/file/{filename}` — inline original file retrieval for browser/PDF viewing with byte-range response support.
- `DELETE /api/v1/documents/{session_id}` — remove the files, records, and vectors of a session.
- `POST /api/v1/documents/ingest` — batch parse, classify, chunk, and vectorize PDF/DOCX files.
- `POST /api/v1/audits/start` — start the configured audit job; mock by default, real agents only when explicitly enabled, with sanitized 503 configuration failures.
- `GET /api/v1/audits/status/{audit_task_id}` — poll mock job status.
- `GET /api/v1/audits/results/{audit_task_id}` — fetch final mock report.
- `GET /api/v1/reports/enterprise/{audit_task_id}` — computed payload for the enterprise PDF.
- `GET /api/v1/rag/...` — read-only retrieval endpoints (legal, session, document).
- `GET /api/v1/legal-sources` — list pinned official legal source metadata.
- `GET /api/v1/legal-sources/{source_id}` — fetch one legal source metadata record.
- `GET /api/v1/legal-sources/{source_id}/file` — stream cached legal source PDF with byte-range support.

## Agent Pipeline Implementation
The "multi-agent" system is 3+ sequential LLM calls with shared working memory:
1. Structure Agent: extract entities, transactions, document map
2. Consistency Agent: cross-document contradiction detection
3. Completeness Agent: mandatory element checklist evaluation
4. Benchmark Agent: IQR range validation against actual pricing
5. Risk Scorer: aggregate findings into NAV-oriented risk report

Each agent reads from shared context and appends structured findings.

## Quality Gates
- Lint (Ruff) must pass before commit.
- Type checking must pass.
- Every finding is traceable to a ruleset rule or source document.
- Risk scores are reproducible from `severity_scoring.json` weights.
