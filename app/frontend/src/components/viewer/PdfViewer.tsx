import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Document, pdfjs } from 'react-pdf'
import 'react-pdf/dist/Page/TextLayer.css'
import type { CitationTarget } from '../../types/viewer'
import { PDF_WORKER_URL } from './loadPdfViewer'
import PdfPage from './PdfPage'
import { PdfLoading, PdfLoadError } from './PdfStatus'

pdfjs.GlobalWorkerOptions.workerSrc = PDF_WORKER_URL

/** Where `pdfjsAssets.ts` puts the files of the library that only some documents need. */
const PDFJS_ASSETS_URL = import.meta.env.DEV
  ? '/node_modules/pdfjs-dist/'
  : `/assets/pdfjs-${pdfjs.version}/`

const PDF_OPTIONS = {
  // Uploaded files are not trusted, so their content must not be compiled with eval.
  isEvalSupported: false,
  // East Asian encodings, fonts that neither the file nor the system has, and JPEG 2000 images.
  cMapUrl: `${PDFJS_ASSETS_URL}cmaps/`,
  standardFontDataUrl: `${PDFJS_ASSETS_URL}standard_fonts/`,
  wasmUrl: `${PDFJS_ASSETS_URL}wasm/`,
  // Loading them in the worker would also turn on color profiles, and common files such as the
  // OECD guidelines would have to wait for the converter.
  useWorkerFetch: false,
}
const A4_ASPECT_RATIO = Math.SQRT2
const PAGE_MARGIN_PX = 8

/**
 * Runs a change of the page size and then shows the same place of the document again.
 * Browsers do not keep the place themselves when the height of the pages is set.
 */
function keepReadingPosition(scroller: HTMLElement, changePageSize: () => void): void {
  const pages = [...scroller.querySelectorAll<HTMLElement>('[data-page-index]')]
  const topPage = pages.find((page) => page.offsetTop + page.offsetHeight > scroller.scrollTop)
  const hiddenShare = topPage ? (scroller.scrollTop - topPage.offsetTop) / topPage.offsetHeight : 0

  changePageSize()

  if (topPage) scroller.scrollTo({ top: topPage.offsetTop + hiddenShare * topPage.offsetHeight })
}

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
    const scroller = scrollerRef.current
    if (scroller === null) return undefined
    const observer = new ResizeObserver(([entry]) => {
      const width = Math.floor(entry.contentRect.width)
      // The pages need their new size at once, before the place in the document is restored.
      keepReadingPosition(scroller, () => flushSync(() => setScrollerWidth(width)))
    })
    observer.observe(scroller)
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
                  aspectRatio={aspectRatio}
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
