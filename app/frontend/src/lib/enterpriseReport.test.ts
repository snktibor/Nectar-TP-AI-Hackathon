import { describe, expect, it } from 'vitest'
import {
  createConsistencyError,
  createEnterprisePayload,
  createReport,
  SESSION_ID,
} from '../test/fixtures'
import { buildPrintableFindings, enterpriseReportFilename } from './enterpriseReport'

describe('buildPrintableFindings', () => {
  it('joins every finding with its number and recommendation', () => {
    const [consistency, benchmark, missing] = buildPrintableFindings(createEnterprisePayload())

    expect(consistency).toMatchObject({
      ref: '#1',
      typeLabel: 'Konzisztencia',
      title: 'Cím 1',
      snippet: 'Szerződés: 50.000.000 Ft, Local File: 45.000.000 Ft.',
      legalBasis: ['OECD_TPG_2022.para_1.51-1.106', 'HU_VAT_Act_CXXVII_2007.section_58'],
    })
    expect(consistency.recommendation).toContain('Javaslat 1')
    expect(consistency.sources).toEqual([
      'hig_contracts_2024.pdf',
      'hig_local_file_2024_faulty.pdf (12. sor)',
      'hig_contracts_2024.pdf · 7. oldal',
      'hig_local_file_2024_faulty.pdf · 12. oldal',
    ])
    expect(benchmark).toMatchObject({ ref: '#2', title: 'berry_ratio' })
    expect(benchmark.description).toContain('Megfigyelt érték: 1.19. Tartomány: 1.05 - 1.1.')
    expect(missing).toMatchObject({ ref: '#3', typeLabel: 'Teljesség' })
  })

  it('names a general legal basis when the agent gave none', () => {
    const missing = buildPrintableFindings(createEnterprisePayload())[2]
    expect(missing.legalBasis).toHaveLength(3)
  })

  it('lists a reference that the agent repeated only once', () => {
    const { attribution, ...error } = createConsistencyError()
    const references = ['45_2025_NGM.section_6', '45_2025_NGM.section_6', ' ']
    const report = createReport({
      consistency_errors: [
        { ...error, attribution: attribution && { ...attribution, legal_references: references } },
      ],
      benchmark_risks: [],
      missing_elements: [],
    })
    const [finding] = buildPrintableFindings(createEnterprisePayload(report))
    expect(finding.legalBasis).toEqual(['45_2025_NGM.section_6'])
  })

  it('orders the findings by number, not by text', () => {
    const report = createReport({
      consistency_errors: Array.from({ length: 12 }, (_, index) =>
        createConsistencyError({ error_id: `error-${index + 1}` }),
      ),
      benchmark_risks: [],
      missing_elements: [],
    })
    const payload = createEnterprisePayload(report)
    const sortedAsText = [...payload.remediation_plan.all_actions].sort((a, b) =>
      a.finding_ref < b.finding_ref ? -1 : 1,
    )
    const findings = buildPrintableFindings({
      ...payload,
      remediation_plan: { ...payload.remediation_plan, all_actions: sortedAsText },
    })
    expect(findings.map(({ ref }) => ref)).toEqual(
      Array.from({ length: 12 }, (_, index) => `#${index + 1}`),
    )
  })
})

describe('enterpriseReportFilename', () => {
  it('uses the session and the date of the audit', () => {
    expect(enterpriseReportFilename(createReport())).toBe(
      `NectarTP_Enterprise_Report_${SESSION_ID.slice(0, 8)}_2026-05-12.pdf`,
    )
  })
})
