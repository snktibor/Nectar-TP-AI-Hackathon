import { describe, expect, it } from 'vitest'
import {
  documentTypeLabel,
  formatBytes,
  formatConfidencePercent,
  isGeneratedReportFilename,
} from './documentDisplay'

describe('documentDisplay', () => {
  it('has a label for every document type', () => {
    expect(documentTypeLabel('benchmark_study')).toBe('Benchmark tanulmány')
    expect(documentTypeLabel('something_new')).toBe('Egyéb dokumentum')
  })

  it('shows file sizes in a readable unit', () => {
    expect([512, 2048, 3 * 1024 * 1024].map(formatBytes)).toEqual(['512 B', '2.0 KB', '3.0 MB'])
  })

  it('never claims certainty for a classification', () => {
    expect([1, 0.973, -1].map(formatConfidencePercent)).toEqual([99, 97, 0])
  })

  it.each([
    ['HIG_TP_Report_2024.pdf', true],
    ['NectarTP_Enterprise_Report_11111111_2026-12-25.pdf', true],
    ['Transzferár_Megfelelőségi_Jelentés.pdf', true],
    ['hig_local_file_2024.pdf', false],
    ['HIG_Contracts_2024.pdf', false],
  ])('recognises %s as a generated report: %s', (filename, expected) => {
    expect(isGeneratedReportFilename(filename)).toBe(expected)
  })
})
