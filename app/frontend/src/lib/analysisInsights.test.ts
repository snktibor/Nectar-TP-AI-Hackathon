import { describe, expect, it } from 'vitest'
import {
  createAgentRun,
  createBenchmarkRisk,
  createConsistencyError,
  createReport,
} from '../test/fixtures'
import { buildExecutiveStats, formatCompactForint } from './analysisInsights'

describe('buildExecutiveStats', () => {
  it('derives every value from the report', () => {
    expect(buildExecutiveStats(createReport())).toEqual({
      estimatedNavExposureFt: 5_000_000,
      totalFindings: 3,
      benchmarkOvershootPercent: expect.closeTo(8.18, 2),
      criticalCount: 1,
      successfulAgentRuns: 2,
      totalAgentRuns: 2,
    })
  })

  it('claims no exposure and no overshoot without a basis in the findings', () => {
    const report = createReport({
      consistency_errors: [
        createConsistencyError({ description: 'A számla dátuma 91 nappal korábbi.', evidence: null }),
      ],
      benchmark_risks: [createBenchmarkRisk({ observed_value: 1.08 })],
      agent_runs: [createAgentRun({ status: 'timeout' })],
    })
    expect(buildExecutiveStats(report)).toMatchObject({
      estimatedNavExposureFt: null,
      benchmarkOvershootPercent: null,
      successfulAgentRuns: 0,
    })
  })
})

describe('formatCompactForint', () => {
  it.each([
    [5_000_000, '5 M Ft'],
    [12_500_000, '12,5 M Ft'],
    [900, '900 Ft'],
  ])('writes %i as %s', (value, expected) => {
    expect(formatCompactForint(value)).toBe(expected)
  })
})
