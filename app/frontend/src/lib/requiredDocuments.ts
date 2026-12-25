import { isClassificationConfidenceAccepted, isGeneratedReportFilename } from './documentDisplay'
import type { IngestedDocument } from '../types/api'

const REQUIRED_DOCUMENT_TYPE_LABELS = {
  master_file: 'Master File',
  local_file: 'Local File',
  contract: 'Contract',
  benchmark_study: 'Benchmark Study',
  invoice: 'Invoice',
} as const

export type RequiredDocumentType = keyof typeof REQUIRED_DOCUMENT_TYPE_LABELS

const REQUIRED_DOCUMENT_TYPES = Object.keys(
  REQUIRED_DOCUMENT_TYPE_LABELS,
) as readonly RequiredDocumentType[]

/** An audit needs exactly one document of every required type. */
export const REQUIRED_DOCUMENT_COUNT = REQUIRED_DOCUMENT_TYPES.length

export function requiredTypeLabel(type: RequiredDocumentType): string {
  return REQUIRED_DOCUMENT_TYPE_LABELS[type]
}

function isRequiredDocumentType(value: string): value is RequiredDocumentType {
  return value in REQUIRED_DOCUMENT_TYPE_LABELS
}

interface FileIssueBase {
  /** Position of the document in the ingested batch. */
  readonly slot: number
  readonly filename: string
}

type FileIssue = FileIssueBase &
  (
    | { readonly kind: 'file_failed' }
    | { readonly kind: 'file_generated_report' }
    | { readonly kind: 'file_misclassified'; readonly detectedType: string }
    | {
        readonly kind: 'file_low_confidence'
        readonly detectedType: RequiredDocumentType
        readonly confidence: number
      }
    | {
        readonly kind: 'file_duplicate_required'
        readonly detectedType: RequiredDocumentType
        readonly missingTypes: readonly RequiredDocumentType[]
      }
  )

export type ClassificationIssue =
  | FileIssue
  | { readonly kind: 'missing_required'; readonly requiredType: RequiredDocumentType }

function findFileIssue(document: IngestedDocument, slot: number): FileIssue | null {
  const { filename, detected_type: detectedType, confidence } = document
  if (document.status === 'failed') return { kind: 'file_failed', slot, filename }
  if (isGeneratedReportFilename(filename)) return { kind: 'file_generated_report', slot, filename }
  if (!isRequiredDocumentType(detectedType)) {
    return { kind: 'file_misclassified', slot, filename, detectedType }
  }
  if (!isClassificationConfidenceAccepted(confidence)) {
    return { kind: 'file_low_confidence', slot, filename, detectedType, confidence }
  }
  return null
}

/** Everything that keeps this set of ingested documents from being audited. */
export function findClassificationIssues(
  documents: readonly IngestedDocument[],
): ClassificationIssue[] {
  const issuesBySlot = documents.map(findFileIssue)
  const fileIssues = issuesBySlot.filter((issue) => issue !== null)

  // A file with an issue of its own is replaced anyway, so it makes no good file a duplicate.
  const goodSlots = (type: RequiredDocumentType): number[] =>
    documents.flatMap((document, slot) =>
      issuesBySlot[slot] === null && document.detected_type === type ? [slot] : [],
    )
  // A doubtful file already asks for a better one of its type.
  const hasDoubtfulFile = (type: RequiredDocumentType): boolean =>
    fileIssues.some((issue) => issue.kind === 'file_low_confidence' && issue.detectedType === type)
  const missingTypes = REQUIRED_DOCUMENT_TYPES.filter(
    (type) => goodSlots(type).length === 0 && !hasDoubtfulFile(type),
  )
  if (missingTypes.length === 0) return fileIssues

  const missingIssues = missingTypes.map(
    (requiredType): ClassificationIssue => ({ kind: 'missing_required', requiredType }),
  )
  const duplicateIssues = REQUIRED_DOCUMENT_TYPES.flatMap((detectedType) =>
    goodSlots(detectedType)
      .slice(1)
      .map(
        (slot): ClassificationIssue => ({
          kind: 'file_duplicate_required',
          slot,
          filename: documents[slot].filename,
          detectedType,
          missingTypes,
        }),
      ),
  )
  return [...fileIssues, ...missingIssues, ...duplicateIssues]
}

/** Positions of the documents that have to be replaced to resolve the issues. */
export function findReplaceableSlots(issues: readonly ClassificationIssue[]): number[] {
  return [...new Set(issues.flatMap((issue) => ('slot' in issue ? [issue.slot] : [])))]
}

export function isReadyForAudit(documents: readonly IngestedDocument[]): boolean {
  return (
    documents.length === REQUIRED_DOCUMENT_COUNT && findClassificationIssues(documents).length === 0
  )
}
