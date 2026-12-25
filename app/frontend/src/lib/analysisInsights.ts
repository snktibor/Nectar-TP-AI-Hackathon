import type { BackendAuditReport } from './backendAudit'
import { listFindings } from './findings'

export interface ExecutiveStats {
  readonly totalFindings: number
  /** Largest excess over the upper end of a benchmark range, null when all values fit. */
  readonly benchmarkOvershootPercent: number | null
  readonly criticalCount: number
  readonly successfulAgentRuns: number
  readonly totalAgentRuns: number
}

function calculateBenchmarkOvershootPercent(report: BackendAuditReport): number | null {
  const overshoots = report.benchmark_risks
    .filter((risk) => risk.benchmark_range[1] > 0 && risk.observed_value > risk.benchmark_range[1])
    .map((risk) => (risk.observed_value / risk.benchmark_range[1] - 1) * 100)
  return overshoots.length > 0 ? Math.max(...overshoots) : null
}

export function buildExecutiveStats(report: BackendAuditReport): ExecutiveStats {
  const findings = listFindings(report)
  return {
    totalFindings: findings.length,
    benchmarkOvershootPercent: calculateBenchmarkOvershootPercent(report),
    criticalCount: findings.filter(({ finding }) => finding.severity === 'critical').length,
    successfulAgentRuns: report.agent_runs.filter((run) => run.status === 'ok').length,
    totalAgentRuns: report.agent_runs.length,
  }
}
