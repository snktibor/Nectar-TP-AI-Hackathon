import type { CitationTarget } from '../types/viewer'

const HIGHLIGHT_CLASS = 'phantom-citation-highlight'
const MIN_QUOTE_LENGTH = 3
/** Long quotes may differ from the page text further on, so their start is tried as well. */
const QUOTE_START_LENGTH = 50
const MIN_KEYWORD_LENGTH = 6
const MAX_KEYWORDS = 8
const KEYWORD_WINDOW_SPANS = 11
const QUOTE_STOPWORDS = new Set(['szerint', 'alapján'])

/** The part of the page text that one text-layer span contributes. */
interface SpanRange {
  readonly span: HTMLElement
  readonly start: number
  readonly end: number
}

/**
 * The parser and the viewer split words and lines at different places, so texts are
 * compared without any whitespace.
 */
function compact(text: string): string {
  return text.toLowerCase().replace(/\s+/g, '')
}

function readPageText(spans: readonly HTMLElement[]): { ranges: SpanRange[]; text: string } {
  const ranges: SpanRange[] = []
  let text = ''
  for (const span of spans) {
    const start = text.length
    text += compact(span.textContent ?? '')
    if (text.length > start) ranges.push({ span, start, end: text.length })
  }
  return { ranges, text }
}

function spansBetween(ranges: readonly SpanRange[], start: number, end: number): HTMLElement[] {
  return ranges.filter((range) => range.start < end && range.end > start).map(({ span }) => span)
}

/** Finds a heading or paragraph number, which always opens a span. */
function findMarker(ranges: readonly SpanRange[], text: string, marker: string): HTMLElement[] {
  const needle = compact(marker)
  const first = ranges.find((range) => text.startsWith(needle, range.start))
  return first ? spansBetween(ranges, first.start, first.start + needle.length) : []
}

function findQuote(ranges: readonly SpanRange[], text: string, quote: string): HTMLElement[] {
  const needle = compact(quote)
  if (needle.length < MIN_QUOTE_LENGTH) return []

  for (const candidate of [needle, needle.slice(0, QUOTE_START_LENGTH)]) {
    const start = text.indexOf(candidate)
    if (start !== -1) return spansBetween(ranges, start, start + candidate.length)
  }
  return []
}

/** Offsets count from the start of the document, so they only fit its first page. */
function findByOffsets(
  spans: readonly HTMLElement[],
  charStart: number,
  charEnd: number,
): HTMLElement[] {
  let offset = 0
  return spans.filter((span) => {
    const start = offset
    offset += span.textContent?.length ?? 0
    return start < charEnd && offset > charStart
  })
}

function extractKeywords(quote: string): string[] {
  const words = quote.toLowerCase().match(/[\p{L}\d%]+(?:[.,-][\p{L}\d%]+)*/gu) ?? []
  const keywords = words.filter(
    (word) => /\d/.test(word) || (word.length >= MIN_KEYWORD_LENGTH && !QUOTE_STOPWORDS.has(word)),
  )
  return [...new Set(keywords)].sort((a, b) => b.length - a.length).slice(0, MAX_KEYWORDS)
}

/** The stretch of the page that shares the most keywords with a reworded quote. */
function findByKeywords(spans: readonly HTMLElement[], quote: string): HTMLElement[] {
  const keywords = extractKeywords(quote)
  let best: { matches: number; spans: readonly HTMLElement[] } = { matches: 0, spans: [] }
  for (let start = 0; start < spans.length; start += 1) {
    const candidate = spans.slice(start, start + KEYWORD_WINDOW_SPANS)
    const text = candidate.map((span) => span.textContent ?? '').join(' ').toLowerCase()
    const matches = keywords.filter((keyword) => text.includes(keyword)).length
    if (matches > best.matches) best = { matches, spans: candidate }
  }
  return [...best.spans]
}

function findCitedSpans(spans: readonly HTMLElement[], citation: CitationTarget): HTMLElement[] {
  const { quote, label, page, charStart, charEnd } = citation
  const { ranges, text } = readPageText(spans)

  // Labelled references carry a marker such as "6. §". Without a hit nothing is marked.
  if (label !== undefined) return quote === null ? [] : findMarker(ranges, text, quote)

  const quoted = quote === null ? [] : findQuote(ranges, text, quote)
  if (quoted.length > 0) return quoted
  if (page === 0 && charStart !== null && charEnd !== null) {
    return findByOffsets(spans, charStart, charEnd)
  }
  return quote === null ? [] : findByKeywords(spans, quote)
}

export function clearHighlights(container: HTMLElement): void {
  for (const element of container.querySelectorAll(`.${HIGHLIGHT_CLASS}`)) {
    element.classList.remove(HIGHLIGHT_CLASS)
  }
}

/** Marks the cited text in the text layer of a rendered page, as far as it can be found. */
export function highlightCitation(container: HTMLElement, citation: CitationTarget): void {
  clearHighlights(container)
  const spans = [
    ...container.querySelectorAll<HTMLElement>('.react-pdf__Page__textContent span:not(:has(span))'),
  ]
  for (const span of findCitedSpans(spans, citation)) {
    span.classList.add(HIGHLIGHT_CLASS)
  }
}
