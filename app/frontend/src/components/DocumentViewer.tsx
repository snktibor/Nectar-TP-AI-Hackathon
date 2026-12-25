import { useEffect, useRef, useState } from 'react'
import { FileText, Scale, X } from 'lucide-react'
import { phantomDesign } from '../design-system/phantomDesign'
import { useLazyModule } from '../hooks/useLazyModule'
import { documentFileUrl, legalSourceFileUrl } from '../lib/backendClient'
import type { CitationTarget } from '../types/viewer'
import { loadPdfViewer } from './viewer/loadPdfViewer'
import { PdfLoading, PdfLoadError } from './viewer/PdfStatus'

/** Address of the cited PDF, or null when the app cannot show the document. */
function resolvePdfUrl(citation: CitationTarget, sessionId: string | null): string | null {
  if (citation.sourceKind === 'legal') {
    return citation.legalSourceId ? legalSourceFileUrl(citation.legalSourceId) : null
  }
  const isPdf = citation.filename.toLowerCase().endsWith('.pdf')
  return isPdf && sessionId !== null ? documentFileUrl(sessionId, citation.filename) : null
}

interface ViewerHeaderProps {
  readonly citation: CitationTarget
  /** Page shown by the viewer, or null when the document has no preview. */
  readonly pageNumber: number | null
  readonly onClose: () => void
}

function ViewerHeader({ citation, pageNumber, onClose }: ViewerHeaderProps): JSX.Element {
  const { label, filename, sourceKind, isExactPage = true } = citation
  const details: string[] = []
  if (label !== undefined) details.push(filename)
  else if (sourceKind === 'legal') details.push('Jogi hivatkozás')
  if (pageNumber !== null) {
    details.push(`Cél: ${pageNumber}. oldal${isExactPage ? '' : ' (becsült)'}`)
  }

  return (
    <div className="flex shrink-0 items-center justify-between gap-2 border-b border-phantom-line bg-phantom-surface px-4 py-3 animate-phantom-fade-in-down">
      <div className="min-w-0 flex-1">
        <h2
          className={[
            'break-all text-sm font-semibold',
            label === undefined ? 'text-phantom-ink' : 'font-mono text-phantom-accent-text',
          ].join(' ')}
        >
          {label ?? filename}
        </h2>
        <p className="break-all text-xs text-phantom-subtle">{details.join(' · ')}</p>
      </div>
      <button
        type="button"
        onClick={onClose}
        aria-label="PDF nézet bezárása"
        title="Bezárás"
        className={`${phantomDesign.components.buttonQuiet} h-8 w-8`}
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  )
}

/** Stands in for the pages of a Word file or of a legal source without a PDF. */
function NoPreview({ citation }: Readonly<{ citation: CitationTarget }>): JSX.Element {
  const isLegal = citation.sourceKind === 'legal'
  const Icon = isLegal ? Scale : FileText
  // The text of a labelled reference is only a search hint, not a quote.
  const quote = citation.label === undefined ? citation.quote : null

  return (
    <div className="h-full overflow-y-auto p-4">
      <div className={`${phantomDesign.components.subtleCard} animate-phantom-scale-in`}>
        <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.06em] text-phantom-subtle">
          <Icon className="h-4 w-4 shrink-0 text-phantom-accent" aria-hidden="true" />
          {isLegal ? 'Jogi hivatkozás' : 'Word dokumentum'}
        </p>
        <p className="mt-2 text-sm text-phantom-muted">
          {isLegal
            ? 'A dokumentum PDF-je jelenleg nem elérhető az alkalmazásban.'
            : 'A Word dokumentumok előnézete nem elérhető az alkalmazásban.'}
        </p>
        {quote && (
          <blockquote className="mt-3 break-words border-l-4 border-phantom-accent pl-3 text-sm italic text-phantom-ink">
            {quote}
          </blockquote>
        )}
        {isLegal && (
          <div
            className={`mt-3 rounded-phantom-control border px-3 py-2 text-xs ${phantomDesign.severity.medium.surface}`}
          >
            <p className="font-semibold">Forrás</p>
            <p className="mt-0.5">
              Az eredeti jogszabály szövegét keresd fel a hivatalos Magyar Közlönyben vagy az
              EUR-Lex portálon.
            </p>
          </div>
        )}
      </div>
    </div>
  )
}

interface PdfPreviewProps {
  readonly url: string
  readonly citation: CitationTarget
  readonly targetPage: number
  readonly pageCount: number | null
  readonly onPageCount: (pageCount: number) => void
}

function PdfPreview(props: PdfPreviewProps): JSX.Element {
  const viewer = useLazyModule(loadPdfViewer)
  if (viewer.status === 'loading') return <PdfLoading />
  if (viewer.status === 'error') return <PdfLoadError onRetry={viewer.retry} />

  const { default: PdfViewer } = viewer.module
  return <PdfViewer {...props} />
}

interface DocumentViewerProps {
  readonly citation: CitationTarget
  /** Backend session that holds the uploaded documents. */
  readonly sessionId: string | null
  readonly onClose: () => void
}

/** Shows one document. Mount it with a key per document, so that nothing is left from the last one. */
export default function DocumentViewer({
  citation,
  sessionId,
  onClose,
}: DocumentViewerProps): JSX.Element {
  const sectionRef = useRef<HTMLElement>(null)
  const [pageCount, setPageCount] = useState<number | null>(null)
  const pdfUrl = resolvePdfUrl(citation, sessionId)
  const targetPage = pageCount === null ? citation.page : Math.min(citation.page, pageCount - 1)

  // On small screens the findings are below the viewer, so a click there has to scroll up.
  useEffect(() => {
    sectionRef.current?.scrollIntoView({ block: 'start' })
  }, [citation])

  return (
    <section
      ref={sectionRef}
      aria-label="Dokumentum nézet"
      className="flex h-[calc(100svh-5rem)] flex-col overflow-hidden rounded-phantom-card border border-phantom-line bg-phantom-surface animate-phantom-fade-in lg:h-full"
    >
      <ViewerHeader
        citation={citation}
        pageNumber={pdfUrl === null ? null : targetPage + 1}
        onClose={onClose}
      />
      <div className="min-h-0 flex-1 bg-phantom-canvas">
        {pdfUrl === null ? (
          <NoPreview citation={citation} />
        ) : (
          <PdfPreview
            url={pdfUrl}
            citation={citation}
            targetPage={targetPage}
            pageCount={pageCount}
            onPageCount={setPageCount}
          />
        )}
      </div>
    </section>
  )
}
