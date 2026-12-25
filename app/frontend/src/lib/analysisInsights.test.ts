import { describe, expect, it } from 'vitest'
import { createAgentRun, createBenchmarkRisk, createReport } from '../test/fixtures'
import { buildExecutiveStats } from './analysisInsights'

describe('buildExecutiveStats', () => {
  it('derives every value from the report', () => {
    expect(buildExecutiveStats(createReport())).toEqual({
      totalFindings: 3,
      benchmarkOvershootPercent: expect.closeTo(8.18, 2),
      criticalCount: 1,
      successfulAgentRuns: 2,
      totalAgentRuns: 2,
    })
  })

  it('claims no overshoot without a basis in the findings', () => {
    const report = createReport({
      benchmark_risks: [createBenchmarkRisk({ observed_value: 1.08 })],
      agent_runs: [createAgentRun({ status: 'timeout' })],
    })
    expect(buildExecutiveStats(report)).toMatchObject({
      benchmarkOvershootPercent: null,
      successfulAgentRuns: 0,
    })
  })
})
