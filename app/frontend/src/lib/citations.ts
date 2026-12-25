import type { BackendEvidenceChunk } from './backendAudit'
import { legalSourceIdForFilename, resolveLegalReference } from './legalDocs'
import type { CitationTarget } from '../types/viewer'

/** Backend evidence pages are 1-based labels. Older payloads may use 0 for the first page. */
export function evidencePageNumber(page: number): number {
  return Math.max(1, page)
}

function evidencePageToPdfPageIndex(page: number): number {
  return evidencePageNumber(page) - 1
}

export function formatEvidencePage(page: number): string {
  return `p${evidencePageNumber(page)}`
}

export function isDocumentEvidence(chunk: BackendEvidenceChunk): boolean {
  return (chunk.source_kind ?? 'document') === 'document'
}

export function evidenceChunkToCitationTarget(
  chunk: BackendEvidenceChunk,
  fallbackQuote: string | null = null,
): CitationTarget {
  const target: CitationTarget = {
    filename: chunk.filename,
    page: evidencePageToPdfPageIndex(chunk.page),
    charStart: chunk.char_start ?? null,
    charEnd: chunk.char_end ?? null,
    sourceKind: chunk.source_kind ?? 'document',
    quote: chunk.quote ?? fallbackQuote,
  }
  if (isDocumentEvidence(chunk)) return target

  return { ...target, legalSourceId: chunk.source_id ?? legalSourceIdForFilename(chunk.filename) }
}

/** Viewer target of a legal reference, or null when its source document is unknown. */
export function legalReferenceToCitationTarget(reference: string): CitationTarget | null {
  const target = resolveLegalReference(reference)
  if (target === null) return null

  return {
    filename: target.filename,
    page: target.page,
    charStart: null,
    charEnd: null,
    sourceKind: 'legal',
    quote: target.highlightHint,
    legalSourceId: target.sourceId,
    label: reference,
    isExactPage: target.isExactPage,
  }
}

/** Opens an uploaded document at its first page without marking a citation. */
export function documentPreviewTarget(filename: string): CitationTarget {
  return {
    filename,
    page: 0,
    charStart: null,
    charEnd: null,
    sourceKind: 'document',
    quote: null,
  }
}
