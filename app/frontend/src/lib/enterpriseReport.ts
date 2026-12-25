import type {
  BackendAuditReport,
  BackendEnterpriseReportPayload,
  BackendRemediationAction,
  BackendRiskSeverity,
} from './backendAudit'
import { evidencePageNumber } from './citations'
import { findingKey, listFindings } from './findings'
import type { AnyFinding } from '../types/findings'

/** A finding as it is printed on its own page of the enterprise report. */
export interface PrintableFinding {
  readonly id: string
  readonly ref: string
  readonly typeLabel: string
  readonly severity: BackendRiskSeverity
  readonly title: string
  readonly description: string
  readonly sources: readonly string[]
  readonly snippet: string
  readonly legalBasis: readonly string[]
  readonly recommendation: string
}

const TYPE_LABELS: Readonly<Record<AnyFinding['kind'], string>> = {
  consistency: 'Konzisztencia',
  benchmark: 'Benchmark',
  missing: 'Teljesség',
}

/**
 * General legal basis of a finding type, printed when the agent named no reference. The tax
 * year decides which decree on the documentation applies: see 45/2025 NGM 15. §.
 */
const DEFAULT_LEGAL_BASIS: Readonly<Record<AnyFinding['kind'], readonly string[]>> = {
  consistency: [
    'Tao. tv. 18. § (5) - az árat alátámasztó tények rögzítése',
    'Tao. tv. 18. § (1) - kapcsolt ügyletek árazása',
    'Art. 215. § - adóhiány és adóbírság',
  ],
  benchmark: [
    'Tao. tv. 18. § (9) - interkvartilis tartomány',
    'Tao. tv. 18. § (12) - korrekció a mediánra',
    'OECD TPG 3.55-3.66 - interkvartilis értelmezés',
  ],
  missing: [
    '45/2025 NGM 5-6. §, 2026 előtt kezdődött adóévre 32/2017 NGM - kötelező dokumentációs elemek',
    'Art. 230. § - mulasztási bírság',
    'OECD TPG Ch. VII - intra-group service dokumentáció',
  ],
}

function describe({ kind, finding }: AnyFinding): string {
  if (kind === 'benchmark') {
    const [low, high] = finding.benchmark_range
    return `${finding.rationale} Megfigyelt érték: ${finding.observed_value}. Tartomány: ${low} - ${high}.`
  }
  if (kind === 'missing') {
    return `${finding.description} Elvárt dokumentum: ${finding.expected_in}. Kötelező jogalap: ${finding.required_by}.`
  }
  return finding.description
}

function listSources({ kind, finding }: AnyFinding): string[] {
  const locations = (kind === 'missing' ? [] : finding.locations).map(
    ({ filename, line_numbers: lines }) =>
      lines?.length ? `${filename} (${lines.join(', ')}. sor)` : filename,
  )
  const evidence = (finding.attribution?.evidence_chunks ?? []).map(
    ({ filename, page }) => `${filename} · ${evidencePageNumber(page)}. oldal`,
  )
  return [...new Set([...locations, ...evidence])]
}

function findSnippet({ kind, finding }: AnyFinding): string {
  const statedEvidence = kind === 'consistency' ? finding.evidence : null
  const quotes = finding.attribution?.evidence_chunks.map(({ quote }) => quote) ?? []
  return (
    [statedEvidence, ...quotes].find(Boolean) ?? 'Ehhez a megállapításhoz nem tartozik idézet.'
  )
}

function toPrintableFinding(
  entry: AnyFinding,
  { finding_ref: ref, title, recommendation }: BackendRemediationAction,
): PrintableFinding {
  const { kind, finding } = entry
  const references = [...new Set(finding.attribution?.legal_references)].filter((item) => item.trim())
  return {
    id: findingKey(entry),
    ref,
    typeLabel: TYPE_LABELS[kind],
    severity: finding.severity,
    title: kind === 'benchmark' ? finding.metric : title,
    description: describe(entry),
    sources: listSources(entry),
    snippet: findSnippet(entry),
    legalBasis: references.length > 0 ? references : DEFAULT_LEGAL_BASIS[kind],
    recommendation,
  }
}

function refNumber({ ref }: PrintableFinding): number {
  return Number.parseInt(ref.replace(/\D/g, ''), 10)
}

/** Findings in the order of their numbers, which the backend assigns by severity. */
export function buildPrintableFindings({
  source_report: report,
  remediation_plan: plan,
}: BackendEnterpriseReportPayload): PrintableFinding[] {
  const entries = new Map(listFindings(report).map((entry) => [findingKey(entry), entry]))
  return plan.all_actions
    .flatMap((action) => {
      const entry = entries.get(action.finding_id)
      return entry ? [toPrintableFinding(entry, action)] : []
    })
    .sort((a, b) => refNumber(a) - refNumber(b))
}

/** Whether the audit result is sample data, not the work of a language model. */
export function isMockAudit({ agent_runs: runs }: BackendAuditReport): boolean {
  return runs.some(({ model }) => model.includes('mock'))
}

export function enterpriseReportFilename({
  session_id: sessionId,
  generated_at: generatedAt,
}: Pick<BackendEnterpriseReportPayload, 'session_id' | 'generated_at'>): string {
  return `NectarTP_Enterprise_Report_${sessionId.slice(0, 8)}_${generatedAt.slice(0, 10)}.pdf`
}

export function formatDateHu(value: string): string {
  return new Date(value).toLocaleDateString('hu-HU')
}
