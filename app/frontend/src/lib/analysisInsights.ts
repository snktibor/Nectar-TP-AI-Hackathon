import type { BackendAuditReport } from './backendAudit'
import { listFindings } from './findings'

export interface ExecutiveStats {
  /** Smallest amount by which the documents contradict each other, null when none is stated. */
  readonly estimatedNavExposureFt: number | null
  readonly totalFindings: number
  /** Largest excess over the upper end of a benchmark range, null when all values fit. */
  readonly benchmarkOvershootPercent: number | null
  readonly criticalCount: number
  readonly successfulAgentRuns: number
  readonly totalAgentRuns: number
}

const FORINT_AMOUNT_REGEX = /(\d{1,3}(?:[.\s]\d{3})+|\d+)\s*Ft/gi
const DISCREPANCY_HINT_REGEX = /eltérés|diszkrepancia|túlszámlázás|korrekció/i
const MIN_PLAUSIBLE_AMOUNT_FT = 1_000_000
const MAX_PLAUSIBLE_AMOUNT_FT = 500_000_000

/** Distinct plausible amounts of a text in ascending order. */
function extractForintAmounts(text: string): number[] {
  const amounts = [...text.matchAll(FORINT_AMOUNT_REGEX)]
    .map((match) => Number.parseInt(match[1].replace(/[.\s]/g, ''), 10))
    .filter((amount) => amount >= MIN_PLAUSIBLE_AMOUNT_FT && amount <= MAX_PLAUSIBLE_AMOUNT_FT)
  return [...new Set(amounts)].sort((a, b) => a - b)
}

/**
 * Reads the disputed amount from the consistency findings: the difference between two
 * amounts of a finding, or the only amount that it mentions.
 */
function estimateNavExposureFt(report: BackendAuditReport): number | null {
  const candidates = report.consistency_errors.flatMap((finding) => {
    const text = `${finding.description} ${finding.evidence ?? ''}`
    if (!DISCREPANCY_HINT_REGEX.test(text)) return []

    const amounts = extractForintAmounts(text)
    return amounts.length === 1
      ? amounts
      : amounts.slice(1).map((amount, index) => amount - amounts[index])
  })
  return candidates.length > 0 ? Math.min(...candidates) : null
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
    estimatedNavExposureFt: estimateNavExposureFt(report),
    totalFindings: findings.length,
    benchmarkOvershootPercent: calculateBenchmarkOvershootPercent(report),
    criticalCount: findings.filter(({ finding }) => finding.severity === 'critical').length,
    successfulAgentRuns: report.agent_runs.filter((run) => run.status === 'ok').length,
    totalAgentRuns: report.agent_runs.length,
  }
}

/** Short amount such as "5 M Ft" or "12,5 M Ft". */
export function formatCompactForint(value: number): string {
  if (value < 1_000_000) return `${Math.round(value).toLocaleString('hu-HU')} Ft`
  const millions = (value / 1_000_000).toLocaleString('hu-HU', { maximumFractionDigits: 1 })
  return `${millions} M Ft`
}
