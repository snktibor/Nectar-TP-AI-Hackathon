import {
  compareSeverityDesc,
  isKnownAgentId,
  type AgentId,
  type BackendAuditReport,
} from './backendAudit'
import type { AnyFinding } from '../types/findings'

/** All findings of a report, most severe first. */
export function listFindings(report: BackendAuditReport): AnyFinding[] {
  return [
    ...report.consistency_errors.map((finding): AnyFinding => ({ kind: 'consistency', finding })),
    ...report.benchmark_risks.map((finding): AnyFinding => ({ kind: 'benchmark', finding })),
    ...report.missing_elements.map((finding): AnyFinding => ({ kind: 'missing', finding })),
  ].sort((a, b) => compareSeverityDesc(a.finding.severity, b.finding.severity))
}

export function findingKey({ kind, finding }: AnyFinding): string {
  if (kind === 'consistency') return finding.error_id
  if (kind === 'benchmark') return finding.risk_id
  return finding.element_id
}

/** The agent that raised a finding, or null when the report does not name a known one. */
export function findingAgentId({ finding }: AnyFinding): AgentId | null {
  const agentId = finding.attribution?.agent_id
  return isKnownAgentId(agentId) ? agentId : null
}

/** Text to look for in the source when the evidence itself carries no quote. */
export function findingFallbackQuote({ kind, finding }: AnyFinding): string {
  if (kind === 'consistency') return finding.evidence ?? finding.description
  if (kind === 'benchmark') return finding.rationale
  return finding.description
}
