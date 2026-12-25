import { useEffect, useRef, useState } from 'react'
import { Document, pdfjs } from 'react-pdf'
import 'react-pdf/dist/Page/TextLayer.css'
import type { CitationTarget } from '../../types/viewer'
import { PDF_WORKER_URL } from './loadPdfViewer'
import PdfPage from './PdfPage'
import { PdfLoading, PdfLoadError } from './PdfStatus'

pdfjs.GlobalWorkerOptions.workerSrc = PDF_WORKER_URL

/** Uploaded files are not trusted, so their content must not be compiled with eval. */
const PDF_OPTIONS = { isEvalSupported: false }
const A4_ASPECT_RATIO = Math.SQRT2
const PAGE_MARGIN_PX = 8

interface PdfViewerProps {
  readonly url: string
  readonly citation: CitationTarget
  /** 0-based page to show, within the document once its length is known. */
  readonly targetPage: number
  /** Null until the document is loaded. */
  readonly pageCount: number | null
  readonly onPageCount: (pageCount: number) => void
}

/** Scrollable pages of a PDF, opened at the cited page. */
export default function PdfViewer({
  url,
  citation,
  targetPage,
  pageCount,
  onPageCount,
}: PdfViewerProps): JSX.Element {
  const scrollerRef = useRef<HTMLDivElement>(null)
  const [scrollerWidth, setScrollerWidth] = useState(0)
  const [aspectRatio, setAspectRatio] = useState(A4_ASPECT_RATIO)
  const [hasError, setHasError] = useState(false)
  const pageWidth = scrollerWidth - PAGE_MARGIN_PX

  useEffect(() => {
    if (scrollerRef.current === null) return undefined
    const observer = new ResizeObserver(([entry]) =>
      setScrollerWidth(Math.floor(entry.contentRect.width)),
    )
    observer.observe(scrollerRef.current)
    return () => observer.disconnect()
  }, [])

  return (
    // The pages would cover an outline of the scroll area, so its focus frame lies above them.
    // It is dark, because the cited page already has a frame in the accent color.
    <div className="relative h-full after:pointer-events-none after:absolute after:inset-0 after:rounded-b-phantom-card has-[>:focus-visible]:after:border-2 has-[>:focus-visible]:after:border-phantom-ink">
      {/* The scrollbar is always there, otherwise its appearance would redraw the first pages. */}
      <div
        ref={scrollerRef}
        role="region"
        aria-label="Dokumentum oldalai"
        tabIndex={0}
        className="relative h-full overflow-x-hidden overflow-y-scroll focus-visible:outline-none"
      >
        {hasError ? (
          <PdfLoadError onRetry={() => setHasError(false)} />
        ) : (
          <Document
            file={url}
            options={PDF_OPTIONS}
            onLoadSuccess={({ numPages }) => onPageCount(numPages)}
            onLoadError={() => setHasError(true)}
            loading={<PdfLoading />}
            className="flex flex-col items-stretch gap-2 px-1 py-2"
          >
            {scrollerWidth > 0 &&
              Array.from({ length: pageCount ?? 0 }, (_, index) => (
                <PdfPage
                  key={index}
                  index={index}
                  pageCount={pageCount ?? 0}
                  width={pageWidth}
                  height={pageWidth * aspectRatio}
                  citation={index === targetPage ? citation : null}
                  scrollerRef={scrollerRef}
                  onAspectRatio={setAspectRatio}
                />
              ))}
          </Document>
        )}
      </div>
    </div>
  )
}
