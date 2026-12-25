# Frontend Layer — NECTAR TP

## What This Is

React + Vite + TypeScript frontend for a transfer pricing documentation consistency auditor. The active screen is an ingest-first split workspace with backend-driven audit progress, finding review, and client-side enterprise PDF export.

## Tech Stack

- React 18 with Vite 8, state in React hooks (no state library, no context)
- TypeScript strict mode
- Tailwind CSS 3.4 for styling
- `@react-pdf/renderer` for browser-side enterprise report PDF generation, `react-pdf` (pdf.js) for viewing PDFs
- `phantomDesign` namespace for reusable frontend design tokens and component class groups
- `src/components/ui/DashboardPrimitives.tsx` for reusable dashboard primitives
- `src/lib/documentDisplay.ts`, `src/lib/backendAudit.ts`, `src/lib/citations.ts`, and `src/lib/findingFilters.ts` for shared display, backend contract, citation routing, and document-finding relation helpers
- Vitest with Testing Library for unit tests, Playwright with axe for end-to-end tests

## Key Screens

1. **Split Workspace** — bal oldali ingest panel és jobb oldali audit/riport munkaterület
2. **Dashboard Shell** — bal navigációs rail lokális kattintható menüállapotokkal, profilblokk nélkül
	- Az `Analízis` és `Riport` külön menüpontok: az analízis összefoglaló és a riport készítés elkülönített bal panel nézetben jelenik meg.
	- Mobil nézetben a navigáció teljes magasságú bal oldali drawer; háttér-scroll zárolt, bezárás X-szel, backdrop/Escape művelettel vagy menüpont választással történik.
3. **Document Ingestor** — drag-drop batch PDF/DOCX feltöltés, maximum 5 fájl, ingest csak pontosan 5 fájl esetén, plusz egyenkénti vagy tömeges csere hiányzó vagy duplikált kötelező kategóriákhoz; a kihagyott fájlokat a felület névvel és okkal jelzi
	- Generált TP-riport fájlok (`*TP_Report*`, `*Megfelelosegi_Jelentes*`) nem tekinthetők forrásdokumentumnak, mindig cserélni kell őket.
	- A kötelező kategóriába sorolt, de 80% alatti klasszifikációs bizalmú dokumentumok blokkoltak: kötelező a fájlcsere, és ilyen készlettel az audit nem indítható.
4. **Classification Validation** — kötelező kategóriák ellenőrzése (`master_file`, `local_file`, `contract`, `benchmark_study`, `invoice`) részletes hibaokokkal és cserélhető fájlok állapotkezelésével; duplikátumnak csak önmagukban hibátlan dokumentumok számítanak, így a bizonytalan másolat cserélendő, nem a jó fájl
5. **Ingest Progress + Results** — explicit loading/success/error/warning állapotok, per-dokumentum klasszifikációs kártyák; kész állapotban a feltöltési útmutató és formátum badge eltűnik, csak a feldolgozási összegzés és dokumentumlista marad.
6. **Re-upload Flow** — feldolgozott dokumentumoknál (hibás készletnél is) az `Újrakezdés` művelet a kategória státusz mellett törli a dokumentumokat a backendről, és visszaállítja az üres feltöltési állapotot (file pickert nem nyit)
7. **Analysis Workspace** — backend audit indítás, státusz polling, majd riport betöltés (`start` → `status` → `results`)
8. **Completed Report Tabs** — megállapítások, ügynök futások, telemetria
9. **Finding Cards** — severity mellett finding-csoport badge jelenik meg (`Konzisztencia hibák`, `Benchmark kockázatok`, `Hiányzó elemek`), működő forráshivatkozással és evidence művelettel.
10. **Enterprise PDF Report** — a `Riport` nézet a `GET /api/v1/reports/enterprise/{id}` adataiból kliensoldali, 20+ oldalas `@react-pdf/renderer` PDF-et generál, valós előrehaladással, középre igazított `PDF letöltés` CTA-val, hiba esetén `Újrapróbálás` gombbal; a PDF minden oldalán bizalmassági lábléc és oldalszám van, és csak a mock futást nevezi mock adatnak (`agent_runs[].model`).
11. **Executive Summary Grid** — a bal oldali Analízis panel a kész futás után dinamikus 2x3 statisztika-gridet jelenít meg valós report adatokból (becsült NAV-kitettség, összes finding, benchmark túllépés, kritikus findingok, sikeres ágensfutások, dokumentum lefedettség); a becsült NAV-kitettség a PDF riport végösszege (`financial_estimate.max_total_huf`), sikertelen lekérésnél `Nincs adat`
12. **Document Evidence Viewer** — PDF hivatkozások céloldal-first renderrel, gyors oldalbetöltéssel és best-effort quote highlighttal; új ablakméretnél az olvasott rész a helyén marad; a jogszabályok PDF-jét a backend szolgálja ki (`GET /api/v1/legal-sources/{source_id}/file`), DOCX fájlnál tájékoztató szöveg jelenik meg

## Critical Rules

- Never reimplement scoring or classification logic — consume from API only.
- Severity colors are the `phantom-severity-*` Tailwind tokens: critical=#D32F2F, high=#F57C00, medium=#FBC02D, low=#388E3C.
- Keep UI design decisions centralized in `src/design-system/phantomDesign.ts`, Tailwind `phantom` tokens, and `--phantom-*` CSS variables.
- **No shadows:** components use border and opacity for elevation. Do not add shadow classes.
- Reuse `DashboardPrimitives` for metric cards, status pills, empty and message panels, spinners, and progress bars before creating local one-off UI.
- Keep document label/formatting logic in `src/lib/documentDisplay.ts`, not duplicated in components.
- Backend evidence chunk pages are source-facing page labels; always convert them through `src/lib/citations.ts` before opening `DocumentViewer`, whose `CitationTarget.page` is a zero-based PDF viewer index.
- Document-specific finding lists and badges must use `src/lib/findingFilters.ts`, matching explicit filenames, locations, evidence chunks, and only then scope fallback.
- `"strict": true` in tsconfig. No `any` type.
- Every async operation has loading, empty, success, and error states.
- Domain terms are consistent: Master File, Local File, benchmark study, finding, severity.
- API response types must match backend Pydantic DTOs.
- Run `npm run lint`, `npm run typecheck`, and `npm test` after every change, and `npm run test:e2e` when a user flow changes. Fix the code, not the test.
- Current active ingest contract is `POST /api/v1/documents/ingest` returning `IngestResponse`.
- Backend calls live in `src/lib/backendClient.ts` only: `POST /api/v1/audits/start`, `GET /api/v1/audits/status/{id}`, `GET /api/v1/audits/results/{id}`, `GET /api/v1/reports/enterprise/{id}`, and `DELETE /api/v1/documents/{session_id}`.
- **One session per ingest:** every ingest sends the full set of 5 files under a new session id, so the backend session holds exactly the documents on screen. The previous session is deleted only after the new ingest succeeded or on `Újrakezdés`, because deleting a session also deletes its report.
- Map ingest results to the files by position, never by name: the backend may change a filename.
- Backend error messages are English and for developers. The user sees the Hungarian text that `src/lib/api.ts` chooses by error code, then by HTTP status. Uploads are never retried automatically.
- **Content Security Policy:** `csp.ts` is written into the production build. No inline scripts and no other origins; `'wasm-unsafe-eval'` and `data:` are needed by the PDF engine. A build without `VITE_API_BASE_URL` prints a warning, because the policy then has to allow port 8000 of every host.
- **Untrusted text:** filenames, quotes, and finding texts are rendered as React text only. Never use `dangerouslySetInnerHTML`, and never turn a backend URL into a link without checking that it is http(s).
- **Lazy PDF code:** import the viewer and the report renderer only through `loadPdfViewer.ts` and `loadReportRenderer.ts`. Do not give the PDF libraries a named chunk in `vite.config.ts`, that puts them into the first page load. `pdfjsAssets.ts` copies the parts of pdf.js that only some documents need (JPEG 2000, character maps, standard fonts) from the installed package into the build.
- **Texts of the PDF report:** the report font does not have every sign and the renderer prints a wrong letter for a missing one. `renderReportPdf.tsx` replaces such signs in the backend's texts; fixed texts must do without them.
- The page tables in `src/lib/legalPages.ts` belong to the PDFs in `app/backend/rulesets/`. `legalPages.test.ts` fails when a source file changes and the tables do not, `legalDocs.test.ts` when a reference of `official_sources.json` does not open its document and page.
- The end-to-end specs share the rate limits of one backend (3 ingests and 2 audit starts per minute). Use the stubs of `e2e/support/stubs.ts` for further cases.
- Sidebar menu interactions are intentionally local-state only; they must not navigate until routing specs are approved.
- Keep `Analízis` and `Riport` as separate menu states while preserving existing internal card design tokens in both views.
- Keep the 5-document ingest rule and required-category set synchronized with frontend validation and backend DTO expectations.
- Audit indítás csak teljes kötelező lefedettség + minimum 80% klasszifikációs bizalom mellett engedélyezett.
- Keep technical SEO baseline wired in `index.html` and `public/` assets (`robots.txt`, `sitemap.xml`, `manifest.webmanifest`).

## Current Frontend File State (2026-12-25)

- `src/App.tsx`: root composition of the workspace; which document or citation is open.
- `src/hooks/useDocumentIngest.ts`: document set, replacement, and backend session lifecycle.
- `src/hooks/useAuditRun.ts` and `src/lib/auditRun.ts`: audit start and polling, one request at a time, with retries for short outages, then the exposure estimate of the report.
- `src/hooks/useReportFile.ts`: preparation of the PDF report and its object URL.
- `src/hooks/useLazyModule.ts`, `src/hooks/useModalDialog.ts`: lazy code with retry, focus and scroll handling of dialogs.
- `src/components/DocumentIngestor.tsx` and `src/components/ingest/`: strict 5-file intake, classification issue diagnostics, targeted/bulk replacement, processed-state summary, and `Újrakezdés` reset action.
- `src/components/AnalysisWorkspace.tsx` and `src/components/analysis/`: phase-based right panel with progress view, findings tab, agent runs tab, and telemetry tab.
- `src/components/AgentStatusStrip.tsx`: state of every agent during and after the audit.
- `src/components/AnalysisReadyView.tsx` and `src/lib/analysisInsights.ts`: statistics of the finished audit.
- `src/components/DocumentViewer.tsx` and `src/components/viewer/`: viewer frame, target-page-first PDF rendering of the pages near the visible area, and best-effort text highlighting (`src/lib/quoteHighlight.ts`).
- `src/components/DashboardShell.tsx`: wider sidebar rail, full-height mobile drawer with scroll lock, overflow-safe labels, non-active colored layer, and no profile footer.
- `src/components/FindingCard.tsx`: severity-first finding cards with type-group badges and shared citation/evidence affordances.
- `src/components/FilteredFindingsPanel.tsx`: selected-document findings resolved through shared filename/location/evidence filtering.
- `src/components/ErrorBoundary.tsx`: message with a reload button when the app fails.
- `src/components/BootLoadingScreen.tsx` and `src/lib/bootIntro.ts`: opening animation, shorter when the page loaded slowly.
- `src/components/report/ReportGeneratorModal.tsx`: progress and download of the PDF report.
- `src/components/report/EnterpriseReportPdfDocument.tsx`, `ReportPrimitives.tsx`, `reportStyles.ts`, `renderReportPdf.tsx`: printable React-PDF report document with executive, risk, finding, remediation, legal, and disclaimer sections.
- `src/lib/api.ts` and `src/lib/backendClient.ts`: envelope handling with Hungarian error texts, and the typed backend calls.
- `src/lib/backendAudit.ts`: typed audit DTOs, stage/severity/forint formatting, and agent label constants.
- `src/lib/requiredDocuments.ts` and `src/lib/fileSelection.ts`: required categories, audit readiness, and the rules for adding or replacing files.
- `src/lib/citations.ts`: backend evidence page label formatting and conversion to PDF viewer page indexes.
- `src/lib/legalDocs.ts` and `src/lib/legalPages.ts`: legal reference texts resolved to a source, a page, and a text to highlight.
- `src/lib/findings.ts`: the findings of all three types as one list, with their keys and agents.
- `src/lib/findingFilters.ts`: shared document-to-finding relation logic for counts and selected-document panels.
- `src/lib/documentDisplay.ts`: document-type labels, confidence threshold, and generated-report filenames.
- `src/lib/enterpriseReport.ts`: printable texts and helpers for the report data of the backend.
- `src/test/`: fixtures, fake backend, and PDF text reader of the unit tests.
- `vite.config.ts`, `csp.ts`, `pdfjsAssets.ts`: production build with its Content Security Policy and the on-demand files of pdf.js.
- `e2e/` and `playwright.config.ts`: end-to-end specs against the production build and the mock-mode backend.
- `public/robots.txt`, `public/sitemap.xml`, `public/manifest.webmanifest`: SEO discoverability and web app metadata baseline.

## UX Standards

- Severity is always visually dominant (color + icon + label).
- Evidence is one click from any finding and must open the correct selected PDF page.
- Keyboard navigable. WCAG AA contrast: `phantom-accent-text` for accent colored text, `phantom-ink` on accent backgrounds, `phantom-focus` for focus rings.
- Hungarian UI labels use `Analízis` wording consistently in workflow states and actions.
- Bilingual ready (HU/EN labels exist in rulesets).
- Base visual style is a clean white dashboard with soft pastel accents.
- Responsive behavior must hold down to 320px without page-level horizontal overflow.
- Long filenames, session IDs, source references, benchmark values, and finding text require explicit overflow handling.
- Motion is short and purposeful, and must respect `prefers-reduced-motion`.
- Current UI is ingest-plus-audit-report first and does not render the legacy dashboard layout.
