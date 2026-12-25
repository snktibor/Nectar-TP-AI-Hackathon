import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { Page } from 'react-pdf'
import { clearHighlights, highlightCitation } from '../../lib/quoteHighlight'
import type { CitationTarget } from '../../types/viewer'
import { Spinner } from '../ui/DashboardPrimitives'

const SCROLL_GAP_PX = 8

interface PdfPageProps {
  /** 0-based position in the document. */
  readonly index: number
  readonly pageCount: number
  readonly width: number
  /** Height for each unit of the width. It keeps the place of the page until it is drawn. */
  readonly aspectRatio: number
  /** Set on the page that the viewer has to show, null on the others. */
  readonly citation: CitationTarget | null
  readonly scrollerRef: RefObject<HTMLElement>
  /** Receives the aspect ratio of the cited page. */
  readonly onAspectRatio: (aspectRatio: number) => void
}

/** One page of the document. It is only drawn on the cited page and near the visible area. */
export default function PdfPage({
  index,
  pageCount,
  width,
  aspectRatio,
  citation,
  scrollerRef,
  onAspectRatio,
}: PdfPageProps): JSX.Element {
  const pageRef = useRef<HTMLDivElement>(null)
  const [isNearView, setIsNearView] = useState(false)
  const [textLayerVersion, setTextLayerVersion] = useState(0)
  const isCited = citation !== null
  const height = width * aspectRatio

  useEffect(() => {
    if (pageRef.current === null) return undefined
    const observer = new IntersectionObserver(
      (entries) => setIsNearView(entries[entries.length - 1].isIntersecting),
      { root: scrollerRef.current, rootMargin: '100% 0px' },
    )
    observer.observe(pageRef.current)
    return () => observer.disconnect()
  }, [scrollerRef])

  // The real aspect ratio moves the pages once, when the cited one is loaded. A new width moves
  // them too, but then the viewer keeps the page that the user is reading.
  useEffect(() => {
    if (citation === null || pageRef.current === null) return
    scrollerRef.current?.scrollTo({ top: pageRef.current.offsetTop - SCROLL_GAP_PX })
  }, [citation, aspectRatio, scrollerRef])

  // The text layer is built again when the width changes, which drops the marks.
  useEffect(() => {
    const page = pageRef.current
    if (citation === null || page === null || textLayerVersion === 0) return undefined
    highlightCitation(page, citation)
    return () => clearHighlights(page)
  }, [citation, textLayerVersion])

  // Has to be stable: react-pdf builds the text layer again for a new callback.
  const handleTextLayer = useCallback(() => setTextLayerVersion((version) => version + 1), [])

  return (
    <div
      ref={pageRef}
      data-page-index={index}
      style={{ minHeight: height }}
      className={[
        'relative bg-phantom-surface',
        isCited ? 'rounded-sm ring-2 ring-phantom-accent ring-offset-2' : '',
      ].join(' ')}
    >
      {(isCited || isNearView) && (
        <Page
          pageNumber={index + 1}
          width={width}
          renderAnnotationLayer={false}
          onLoadSuccess={({ originalHeight, originalWidth }) => {
            if (isCited) onAspectRatio(originalHeight / originalWidth)
          }}
          onRenderTextLayerSuccess={handleTextLayer}
          loading={
            <div style={{ height }} className="flex items-center justify-center">
              <Spinner />
            </div>
          }
          error={
            <p role="alert" className="p-6 text-center text-sm text-phantom-muted">
              Ez az oldal nem jeleníthető meg.
            </p>
          }
        />
      )}
      <div className="absolute bottom-2 right-2 rounded-full bg-phantom-ink/60 px-2 py-0.5 text-[10px] text-white">
        {index + 1} / {pageCount}
      </div>
    </div>
  )
}
