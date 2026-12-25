import type { BackendAuditReport } from './backendAudit'
import { isDocumentEvidence } from './citations'
import { filenameKey } from './filenames'
import { listFindings } from './findings'
import type { IngestedDocument } from '../types/api'
import type { AnyFinding } from '../types/findings'

/** Files that a finding names itself: locations, expected document and document evidence. */
function namedFiles({ kind, finding }: AnyFinding): Set<string> {
  const named =
    kind === 'missing'
      ? [finding.expected_in]
      : finding.locations.map((location) => location.filename)
  const cited = (finding.attribution?.evidence_chunks ?? [])
    .filter(isDocumentEvidence)
    .map((chunk) => chunk.filename)
  return new Set([...named, ...cited].map(filenameKey))
}

/**
 * Findings that belong to a document. A finding that names none of the uploaded files
 * belongs to the documents of its agent's scope instead.
 */
export function findingsForDocument(
  report: BackendAuditReport,
  filename: string,
  documents: readonly IngestedDocument[],
): AnyFinding[] {
  const key = filenameKey(filename)
  const document = documents.find((candidate) => filenameKey(candidate.filename) === key)
  const detectedType = document?.status === 'success' ? document.detected_type : null

  return listFindings(report).filter((entry) => {
    const files = namedFiles(entry)
    if (files.has(key)) return true
    if (documents.some((candidate) => files.has(filenameKey(candidate.filename)))) return false
    return entry.finding.attribution?.doc_type_scope === detectedType
  })
}

export function countFindingsByFilename(
  report: BackendAuditReport,
  documents: readonly IngestedDocument[],
): Readonly<Record<string, number>> {
  return Object.fromEntries(
    documents.map(({ filename }) => [
      filename,
      findingsForDocument(report, filename, documents).length,
    ]),
  )
}
