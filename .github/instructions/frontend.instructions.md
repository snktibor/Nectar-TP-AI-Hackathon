---
description: 'Frontend standards for NECTAR TP React, Vite, TypeScript, and Tailwind UI work.'
applyTo: 'app/frontend/**/*.{ts,tsx,css,js,json}, app/frontend/tailwind.config.js, app/frontend/postcss.config.js'
---

# Frontend Instructions — NECTAR TP

## Project Context
Transfer pricing documentation consistency auditor for PwC Hungary AI Hackathon 2026.
The frontend provides the document upload workflow and risk dashboard for reviewing AI-generated findings.

## Tech Stack
- **Framework:** React 18 with Vite and TypeScript (strict mode)
- **Styling:** Tailwind CSS 3.4
- **State:** React hooks / context (no heavy state library needed for hackathon scope)
- **API client:** Typed `fetch` calls in `src/lib/backendClient.ts` with types matching the backend DTOs
- **Design system:** `phantomDesign` namespace, Tailwind `phantom` tokens, and `--phantom-*` CSS variables

## Architecture
- `app/frontend/` is the root for all frontend code.
- Consumes backend API at `/api/v1/`.
- Never reimplements scoring, classification, or severity logic — all comes from API.
- Domain terms are consistent: Master File, Local File, benchmark study, finding, severity.
- Keep reusable design decisions centralized in `src/design-system/phantomDesign.ts`, `tailwind.config.js`, and `src/index.css`.
- Do not scatter one-off color, spacing, radius, or animation values through components.
- Use `src/components/ui/DashboardPrimitives.tsx` for repeated dashboard UI patterns such as metric cards, status pills, empty and message panels, spinners, and progress bars.
- Keep shared document display helpers in `src/lib/documentDisplay.ts`, backend audit DTO/helpers in `src/lib/backendAudit.ts`, evidence citation routing in `src/lib/citations.ts`, and document-finding relation logic in `src/lib/findingFilters.ts`.
- Active render path is `src/App.tsx` → `src/components/DashboardShell.tsx` → `src/components/DocumentIngestor.tsx` + `src/components/AnalysisWorkspace.tsx`.
- Sidebar menu in `DashboardShell` is intentionally local-state only and must not navigate until a routing contract is approved.
- `DashboardShell` keeps `Analízis` and `Riport` as separate menu points with dedicated left-panel views.
- Mobile `DashboardShell` navigation uses a full-height left drawer with background scroll locked while open.
- Every ingest sends the full set of files under a new session id. The previous session is deleted after the new ingest succeeded or on `Újrakezdés`.
- Backend error messages are English. Show the Hungarian text that `src/lib/api.ts` chooses by error code, and never retry uploads automatically.
- Import the PDF viewer and the report renderer only through `loadPdfViewer.ts` and `loadReportRenderer.ts`, so they stay out of the first page load.
- `csp.ts` writes a Content Security Policy into the production build. No inline scripts, no other origins, no `dangerouslySetInnerHTML`. Set `VITE_API_BASE_URL` for production builds, otherwise port 8000 of every host is allowed.

## Core Screens

### 1. Document Ingestor
- Drag-and-drop or file picker for PDF/DOCX files.
- Enforce max 5 selected files and allow ingest only when exactly 5 files are present.
- Validate file type, duplicate filenames, and 50 MB per-file limit in the UI before sending.
- Treat generated TP report files (for example `*TP_Report*`, `*Megfelelosegi_Jelentes*`) as invalid ingest sources and force replacement.
- Treat required-type classifications below 80% confidence as blocked ingest outcomes and force replacement before audit readiness.
- Support targeted and bulk replacement when the processed set has missing required categories, failed files, or duplicated required categories. Only documents without an issue of their own count as duplicates.
- Call `POST /api/v1/documents/ingest` and render backend classification, confidence, page count, chunk count, and file size.
- Require coverage of `master_file`, `local_file`, `contract`, `benchmark_study`, and `invoice` in the processed result set.
- If coverage is incomplete, show failed files with reasons and list missing required categories.
- Audit start readiness requires complete required coverage and accepted classification confidence for all required documents.
- In done state, hide the upload instruction block and `PDF / DOCX` badge; keep only processed summary and document result list.
- Provide done-state recovery action `Újrakezdés` next to the category status that deletes the documents on the backend and resets the upload state, without opening the file picker.

### 2. Analysis Workspace
- Right-side workspace starts empty until at least one document is successfully classified.
- Analyze CTA calls `POST /api/v1/audits/start` with the active session.
- Poll `GET /api/v1/audits/status/{audit_task_id}` until terminal state.
- On completed status, fetch `GET /api/v1/audits/results/{audit_task_id}` and render report data.
- Left analysis panel shows a dynamic 2-column × 3-row executive stats grid after completion (estimated NAV exposure from `financial_estimate.max_total_huf` of the enterprise report, findings totals, benchmark overshoot, critical count, successful agent runs, document coverage).
- Keep state transitions explicit via `empty`, `ready`, `starting`, `polling`, `completed`, and `failed` phases.

### 3. Analysis Progress
- While audit runs, show stage label, bounded progress bar, and per-agent status strip.
- Polling interval and timers must be cleaned up on terminal states and unmount.
- Start/poll/result failures must surface as recoverable error UI.

### 4. Completed Report Surface
- Findings tab: grouped-by-agent findings plus severity-filtered flat list.
- Agent runs tab: model, prompt, runtime, status, and per-agent finding counts.
- Telemetry tab: token/tool-call totals and per-agent token breakdown table.

### 5. Dashboard Shell
- Left sidebar rail must protect long labels with truncation and `min-w-0` overflow-safe layout.
- Mobile navigation is a full-height left drawer that leaves a small right-side backdrop visible, closes via X/backdrop/Escape/menu selection, and must lock page scrolling underneath.
- Non-active menu items keep subtle colored layer styling and hover feedback.
- `Analízis` and `Riport` are separate tabs and both preserve existing internal card styling.
- The sidebar does not render a profile/settings footer block; do not reintroduce one without an approved interaction contract.

### 6. Document Evidence Viewer
- Open uploaded document and legal citations inside `DocumentViewer`. Legal PDFs come from `GET /api/v1/legal-sources/{source_id}/file`; DOCX files have no preview.
- Prioritize rendering the target citation page before rendering broader PDF context.
- Backend `EvidenceChunk.page` values are source-facing page labels. Convert them through `src/lib/citations.ts` before passing `CitationTarget.page`, which is a zero-based PDF viewer index.
- Selected-document finding panels and document count badges must use `src/lib/findingFilters.ts`, matching explicit filenames, locations, and evidence chunks before falling back to `doc_type_scope`.
- Correct-page navigation is the minimum required behavior; quote highlighting is best-effort and must not block page display.
- Keep PDF loading fast by avoiding unnecessary all-page rendering for evidence citations.

### 7. Severity and Findings
- Findings must carry severity labels and retain backend attribution details where available.
- Finding cards show a finding-group badge beside severity: `Konzisztencia hibák`, `Benchmark kockázatok`, or `Hiányzó elemek`.
- Severity colors are the `phantom-severity-*` Tailwind tokens: critical=#D32F2F, high=#F57C00, medium=#FBC02D, low=#388E3C.

### 8. Enterprise Report PDF
- `Riport` view uses `ReportGeneratorModal` and `@react-pdf/renderer` to generate the enterprise PDF client-side from `GET /api/v1/reports/enterprise/{id}`.
- The modal CTA is centered and shows `PDF letöltés` when available or `Újrapróbálás` on generation failure.
- A confidentiality line stays visible on the `Riport` tab and on every page of the PDF.

## UX Rules
- Severity is visually dominant — color, icon, and label together.
- Evidence is always one click away from any finding.
- Loading, empty, success, and error states for every async operation.
- Keyboard navigable finding list.
- Contrast-safe severity indicators (WCAG AA minimum).
- Hungarian UI labels should use `Analízis` terminology consistently for analysis workflow states and actions.
- Bilingual support ready (HU/EN labels exist in rulesets).
- Base visual language is a clean white dashboard with soft pastel accents suitable for tax analyst workflows.
- Use a 4px spacing rhythm: 4, 8, 12, 16, 20, 24, 32, 40, 48.
- Use Inter-first/system sans typography with zero letter spacing and no viewport-width font scaling.
- Cards and panels use 8px maximum radius unless the component is an intentional pill.
- Hover states use subtle border/background changes; focus states must be keyboard-visible.
- **No shadows:** components use border and opacity for elevation. Do not add shadow classes.
- Motion must be short and purposeful, and must respect `prefers-reduced-motion`.
- Responsive behavior must be stable to 320px width without page-level horizontal overflow.
- Protect long filenames, session IDs, source references, benchmark values, and finding text with truncation, `break-words`, `min-w-0`, or controlled horizontal scrolling.
- Keep technical SEO baseline configured in `index.html` with `description`, `canonical`, OG/Twitter tags, and maintain `public/robots.txt`, `public/sitemap.xml`, and `public/manifest.webmanifest`.

## TypeScript Rules
- `"strict": true` in tsconfig.
- No `any` — use proper types or `unknown` with type guards.
- API response types must match backend Pydantic models.
- Explicit typing at all integration points.

## Quality Gates
- ESLint on save.
- No TypeScript errors before commit.
- All async operations have loading and error states.
- Run `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build` in `app/frontend` after frontend changes, and `npm run test:e2e` when a user flow changes.
- Check 320px, 375px, 768px, 1024px, and desktop widths for overflow-sensitive dashboard changes.
- When frontend behavior contracts change, sync `app/frontend/CLAUDE.md`, `.github/agents/frontend.md`, `.claude/agents/frontend.md`, and this file in the same change set.
