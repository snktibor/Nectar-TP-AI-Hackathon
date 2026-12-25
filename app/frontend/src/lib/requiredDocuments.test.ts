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

  describe.each<[string, Partial<IngestedDocument>, string]>([
    ['a doubtful copy', { filename: 'copy.pdf', confidence: 0.5 }, 'file_low_confidence'],
    ['a report made by this app', { filename: 'TP_Report.pdf' }, 'file_generated_report'],
  ])('with %s of a good file', (_, changes, kind) => {
    const copy = createDocument({ detected_type: 'local_file', ...changes })
    const withoutInvoice = createRequiredDocuments().slice(0, 4)

    it.each([
      ['before', [copy, ...withoutInvoice], 0],
      ['after', [...withoutInvoice, copy], 4],
    ])('replaces only the copy when it comes %s the good file', (_order, documents, copySlot) => {
      const issues = findClassificationIssues(documents)
      expect(issues).toEqual([
        expect.objectContaining({ kind, slot: copySlot }),
        { kind: 'missing_required', requiredType: 'invoice' },
      ])
      expect(findReplaceableSlots(issues)).toEqual([copySlot])
    })
  })

  it('names the type that only a report made by this app would cover', () => {
    const documents = withChange(4, { filename: 'TP_Report.pdf', detected_type: 'invoice' })
    expect(findClassificationIssues(documents)).toEqual([
      { kind: 'file_generated_report', slot: 4, filename: 'TP_Report.pdf' },
      { kind: 'missing_required', requiredType: 'invoice' },
    ])
  })

  it('asks only once for a better file of a doubtful type', () => {
    const issues = findClassificationIssues(withChange(4, { confidence: 0.5 }))
    expect(issues.map(({ kind }) => kind)).toEqual(['file_low_confidence'])
  })
})
