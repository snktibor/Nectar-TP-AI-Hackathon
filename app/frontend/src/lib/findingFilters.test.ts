import { describe, expect, it } from 'vitest'
import {
  createBenchmarkRisk,
  createConsistencyError,
  createEvidence,
  createMissingElement,
  createReport,
  createRequiredDocuments,
} from '../test/fixtures'
import { countFindingsByFilename, findingsForDocument } from './findingFilters'
import { findingKey } from './findings'

const documents = createRequiredDocuments()

function keysFor(report: ReturnType<typeof createReport>, filename: string): string[] {
  return findingsForDocument(report, filename, documents).map(findingKey)
}

describe('findingsForDocument', () => {
  it('finds the findings that name or cite the document, most severe first', () => {
    const report = createReport()
    expect(keysFor(report, 'hig_local_file_2024_faulty.pdf')).toEqual([
      'consistency-1',
      'missing-1',
    ])
    expect(keysFor(report, 'hig_master_file_2024.pdf')).toEqual([])
  })

  it('ignores letter case and folders of the filename', () => {
    const report = createReport({
      consistency_errors: [
        createConsistencyError({
          locations: [{ filename: 'C:\\uploads\\hig_contracts_2024.PDF', line_numbers: null }],
          attribution: null,
        }),
      ],
    })
    expect(keysFor(report, 'HIG_Contracts_2024.pdf')).toEqual(['consistency-1'])
  })

  it('falls back to the scope of the agent when no uploaded file is named', () => {
    const { attribution } = createMissingElement()
    const report = createReport({
      consistency_errors: [],
      benchmark_risks: [],
      missing_elements: [
        createMissingElement({
          expected_in: 'Local File',
          attribution: attribution && { ...attribution, evidence_chunks: [] },
        }),
      ],
    })
    expect(keysFor(report, 'hig_local_file_2024_faulty.pdf')).toEqual(['missing-1'])
    expect(keysFor(report, 'hig_master_file_2024.pdf')).toEqual([])
  })

  it('does not take a legal source for a document', () => {
    const { attribution } = createBenchmarkRisk()
    const legal = createEvidence({ source_kind: 'legal', filename: 'hig_master_file_2024.pdf' })
    const report = createReport({
      consistency_errors: [],
      missing_elements: [],
      benchmark_risks: [
        createBenchmarkRisk({
          attribution: attribution && { ...attribution, evidence_chunks: [legal] },
        }),
      ],
    })
    expect(keysFor(report, 'hig_master_file_2024.pdf')).toEqual([])
  })
})

describe('countFindingsByFilename', () => {
  it('counts the same findings that the panel of the document lists', () => {
    const report = createReport()
    expect(countFindingsByFilename(report, documents)).toEqual({
      'hig_master_file_2024.pdf': 0,
      'hig_local_file_2024_faulty.pdf': 2,
      'HIG_Contracts_2024.pdf': 1,
      'hig_benchmark_study_2024.pdf': 1,
      'HIG_Invoices_2024.pdf': 0,
    })
  })
})
