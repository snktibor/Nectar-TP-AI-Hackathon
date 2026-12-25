# Backend Layer — NECTAR TP

## What This Is

Python FastAPI backend for a transfer pricing documentation consistency auditor. Multi-agent AI pipeline that analyzes TP document packages for contradictions, missing elements, and benchmark deviations.

## Tech Stack

- Python FastAPI (async), Pydantic v2 for DTOs
- ChromaDB for local vector storage via the shared client factory
- Mock agent service is the local default; Claude-backed real agents are opt-in with `NECTAR_USE_REAL_AGENTS=true` and a configured API key
- pypdf / lxml for document parsing; LlamaParse is optional later

## Key Directories

- `rulesets/` — JSON rulesets driving deterministic classification/planned scoring plus pinned official legal-source catalog metadata
- `app/services/` — parser, classifier, chunker, vector store, Chroma client factory, ingest pipeline, session store, retention, mock audit service, real-agent orchestrator, shared audit task registry, LLM adapter
- `app/models/` — Pydantic DTOs and domain models
- `app/api/v1/endpoints/` — FastAPI route handlers (thin, delegate to services)
- `data/chromadb/` — generated local ChromaDB persistence data; `data/chromadb/legal/` holds the legal corpus, built with `python -m scripts.index_rulesets`

## Critical Rules

- Every finding MUST have source references (`doc_id:page:paragraph`).
- Severity and risk scores MUST be computed from `rulesets/severity_scoring.json` weights.
- Legal-corpus indexing MUST be driven by `rulesets/official_sources.json` and validated with `python -m scripts.validate_sources` before rebuild.
- Document classification MUST use `rulesets/document_classification.json` signals, including filename override rules for generated/system reports.
- Classification confidence is strict: low-confidence matches must fall back to `other` and must not be treated as required-category-ready.
- Generated/compliance report filename overrides must force `other` with low confidence to avoid false-ready ingest states.
- TP method identification MUST use `rulesets/tp_method_classification.json` once that ruleset is implemented.
- NAV risk categories MUST use `rulesets/nav_risk_categories.json` once that ruleset is implemented.
- Full type hints everywhere. No `Any` or bare `dict` in public APIs.
- Ruff for lint/format. Fail fast in dev mode.
- No document content in logs, including agent queries and finding descriptions. Treat uploads as confidential.
- CORS must use explicit origin allowlist from settings; wildcard origins are refused at startup.
- 500 responses must not expose internal exception class names or stack details in API payloads.
- Real-agent audit mode must fail fast before background task scheduling when provider credentials are missing.
- Chroma product telemetry is disabled by default for confidential local document processing.

### Security & Reliability Rules

- **Rate limiting:** Protect upload (5/minute), ingest (3/minute), audit-start (2/minute), session delete (30/minute), and retrieval (60/minute) endpoints via slowapi. Limits count per client and endpoint, not per URL (`core/rate_limiter.py`). The 429 response uses the standard envelope (`RATE_LIMITED`) and `Retry-After`.
- **Session TTL:** Session files live in memory and their vectors in ChromaDB for 24 hours after the last upload. `services/store_cleanup.py` then wipes the deleted text, its full-text index entries and the vectors from the ChromaDB files, because Chroma only unlinks them. Every ingest also blanks the unused end of the new vector files, which Chroma fills with leftover memory. Both run in a child process (`services/store_worker.py`): never open the ChromaDB files with Python's `sqlite3` inside the server process, on Linux that damages the database. A run that fails is only logged and repeated by the retention run. The legal corpus has a store of its own (`legal/` in the ChromaDB folder), because wiping rewrites the whole store. `services/retention.py` purges both, and the audit reports held in memory, at startup and every 15 minutes; `DELETE /documents/{session_id}` removes them at once, after any running ingest of that session, together with audits started meanwhile. Files share a memory budget (`NECTAR_MAX_SESSION_STORE_BYTES`); uploads that do not fit are refused with 507 and never push out another session. Report files in `NECTAR_AUDIT_REPORT_DIR` are not purged.
- **Upload validation:** `services/upload_validation.py` sanitizes names and checks the real content (PDF signature, DOCX structure, decompression limits). Defaults: 50 MB per file, 10 files, 250 MB per request, enforced on streamed bodies too. A rejected batch stores nothing, and a file that cannot be read leaves its earlier version in place.
- **Isolated parsing:** `services/isolated_parser.py` extracts text in a child process without credentials, killed when the files of one request have used `NECTAR_PARSE_TIMEOUT_S` (120 s) together. A request is also limited to 2,000,000 characters of text, because indexing cannot be interrupted. Never parse an upload inside the server process.
- **Security headers:** `core/http_security.py` sets `nosniff`, `DENY` framing, `no-referrer`, and `no-store` on every response (legal-source files are public and may be cached). Validation errors never echo the rejected input.
- **Path traversal:** `load_from_datasets()` only compares the requested name with files that exist under `datasets/`; it never builds a path from user input.
- **Prompt injection:** Retrieved text is untrusted: it reaches the model inside `<untrusted_text>` blocks that it cannot close, file names included, and a model quote is kept only when it occurs verbatim in the cited chunk. The dispatcher enforces the 500-character query limit and the result cap itself; the tool schema is only a hint.
- **SSRF hardening:** `verify_tax_number()` accepts only `[A-Z]{2}` country codes and `[A-Z0-9+*]{2,14}` VAT numbers before building the VIES URL.

## Agent Pipeline

Current local default uses a mock async audit pipeline with staged progress. Real Claude-backed agents are available as an explicit opt-in and run as sequential LLM calls with shared context (not LangGraph/CrewAI):

1. Structure Agent → entity/transaction/document map
2. Consistency Agent → cross-document contradictions
3. Completeness Agent → mandatory element checklist
4. Benchmark Agent → IQR range validation
5. Risk Scorer → aggregated NAV-oriented risk report

## API Contract

- REST under `/api/v1/`
- Envelope format: `{success, data, error, meta}`
- `POST /documents/upload`: multipart metadata upload
- `GET /documents/{session_id}`: session document listing
- `GET /documents/{session_id}/file/{filename}`: inline original file retrieval for browser/PDF viewing, including byte-range responses for PDF.js
- `DELETE /documents/{session_id}`: remove the files, records, and vectors of a session
- `POST /documents/ingest`: batch PDF/DOCX parse, classify, chunk, and vectorize
- `POST /audits/start`: triggers the configured audit pipeline, returns a job ID, and returns a sanitized configuration error if real-agent mode lacks credentials
- `GET /legal-sources`: list pinned official legal sources
- `GET /legal-sources/{source_id}`: return metadata for one pinned official legal source
- `GET /legal-sources/{source_id}/file`: stream cached official legal source PDF with byte-range support
- `GET /audits/status/{audit_task_id}`: polling status
- `GET /audits/results/{audit_task_id}`: final report once completed
- `GET /reports/enterprise/{audit_task_id}`: computed payload for the enterprise PDF
- `GET /rag/...`: read-only retrieval endpoints (legal, session, document)
