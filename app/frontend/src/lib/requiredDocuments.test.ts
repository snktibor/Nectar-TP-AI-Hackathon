import { describe, expect, it } from 'vitest'
import { createDocument, createRequiredDocuments } from '../test/fixtures'
import type { IngestedDocument } from '../types/api'
import { findClassificationIssues, findReplaceableSlots, isReadyForAudit } from './requiredDocuments'

/** The five required documents, with some properties of one of them changed. */
function withChange(slot: number, changes: Partial<IngestedDocument>): IngestedDocument[] {
  return createRequiredDocuments().map((document, index) =>
    index === slot ? { ...document, ...changes } : document,
  )
}

describe('findClassificationIssues', () => {
  it('accepts one confident document of every type', () => {
    expect(findClassificationIssues(createRequiredDocuments())).toEqual([])
    expect(isReadyForAudit(createRequiredDocuments())).toBe(true)
    expect(isReadyForAudit(createRequiredDocuments().slice(1))).toBe(false)
  })

  it.each<[string, Partial<IngestedDocument>, string]>([
    ['a file that could not be read', { status: 'failed', detected_type: 'unknown' }, 'file_failed'],
    ['a report made by this app', { filename: 'HIG_TP_Report_2024.pdf' }, 'file_generated_report'],
    ['a document of another type', { detected_type: 'financial_statement' }, 'file_misclassified'],
    ['a doubtful classification', { confidence: 0.79 }, 'file_low_confidence'],
  ])('blocks %s', (_, changes, kind) => {
    const documents = withChange(2, changes)
    const issues = findClassificationIssues(documents)
    expect(issues[0]).toMatchObject({ kind, slot: 2 })
    expect(findReplaceableSlots(issues)).toEqual([2])
    expect(isReadyForAudit(documents)).toBe(false)
  })

  it('offers the second document of a type for the missing one', () => {
    const documents = withChange(4, { filename: 'copy.pdf', detected_type: 'local_file' })
    const issues = findClassificationIssues(documents)
    expect(issues).toEqual([
      { kind: 'missing_required', requiredType: 'invoice' },
      {
        kind: 'file_duplicate_required',
        slot: 4,
        filename: 'copy.pdf',
        detectedType: 'local_file',
        missingTypes: ['invoice'],
      },
    ])
    expect(findReplaceableSlots(issues)).toEqual([4])
  })

  it('lists a document with two problems only once for replacement', () => {
    const documents = [
      ...createRequiredDocuments().slice(0, 4),
      createDocument({ filename: 'copy.pdf', detected_type: 'local_file', confidence: 0.5 }),
    ]
    const issues = findClassificationIssues(documents)
    expect(issues).toHaveLength(3)
    expect(findReplaceableSlots(issues)).toEqual([4])
  })
})
