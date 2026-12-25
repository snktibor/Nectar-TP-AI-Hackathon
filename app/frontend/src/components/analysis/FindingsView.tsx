import { useState } from 'react'
import { AlertCircle, BarChart2, ChevronDown, ClipboardList, SearchCheck } from 'lucide-react'
import { phantomDesign } from '../../design-system/phantomDesign'
import {
  AGENT_LABELS,
  ALL_AGENT_IDS,
  SEVERITIES,
  severityLabel,
  type BackendAuditReport,
  type BackendRiskSeverity,
} from '../../lib/backendAudit'
import { findingAgentId, findingKey, listFindings } from '../../lib/findings'
import type { AnyFinding } from '../../types/findings'
import type { CitationTarget } from '../../types/viewer'
import FindingCard from '../FindingCard'
import { EmptyPanel, MetricCard, StatusPill } from '../ui/DashboardPrimitives'

type CitationHandler = (target: CitationTarget) => void

const FILTER_BUTTON_CLASS =
  'inline-flex h-7 w-full items-center justify-center whitespace-nowrap rounded-full border px-3 text-xs font-medium transition-phantom duration-phantom-base hover:border-phantom-accent/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-phantom-focus max-[359px]:h-6 max-[359px]:px-2 max-[359px]:text-[11px]'
const IDLE_FILTER_CLASS = 'border-phantom-line bg-phantom-surface-muted text-phantom-muted'

function SummaryBanner({ report }: Readonly<{ report: BackendAuditReport }>): JSX.Element {
  return (
    <section className="min-w-0 overflow-hidden rounded-phantom-card border border-phantom-line bg-phantom-surface p-4 animate-phantom-fade-in-up transition-phantom duration-phantom-base hover:border-phantom-line-strong max-[359px]:p-3">
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-[0.06em] text-phantom-subtle">
            Vezetői összefoglaló
          </p>
          <p className="mt-1 break-words text-sm leading-6 text-phantom-ink">{report.summary}</p>
        </div>
        <span
          className={[
            'inline-flex h-7 shrink-0 items-center rounded-full border px-3 text-xs font-semibold uppercase whitespace-nowrap animate-phantom-bounce-in max-[359px]:h-6 max-[359px]:px-2 max-[359px]:text-[11px]',
            phantomDesign.severity[report.overall_risk].surface,
          ].join(' ')}
        >
          {severityLabel(report.overall_risk)}
        </span>
      </div>
    </section>
  )
}

function SeverityFilter({
  selected,
  onSelect,
}: Readonly<{
  selected: BackendRiskSeverity | null
  onSelect: (severity: BackendRiskSeverity | null) => void
}>): JSX.Element {
  return (
    <div
      role="group"
      aria-label="Szűrés súlyosság szerint"
      className="grid min-w-0 grid-cols-2 gap-1.5 animate-phantom-fade-in-up sm:grid-cols-3 xl:grid-cols-5"
      style={{ animationDelay: '240ms' }}
    >
      <button
        type="button"
        aria-pressed={selected === null}
        onClick={() => onSelect(null)}
        className={[
          FILTER_BUTTON_CLASS,
          'hover:bg-phantom-accent-soft/50 hover:text-phantom-accent-text',
          selected === null
            ? 'border-phantom-accent/30 bg-phantom-accent-soft text-phantom-accent-text'
            : IDLE_FILTER_CLASS,
        ].join(' ')}
      >
        Mind
      </button>
      {SEVERITIES.map((severity) => (
        <button
          key={severity}
          type="button"
          aria-pressed={selected === severity}
          onClick={() => onSelect(selected === severity ? null : severity)}
          className={[
            FILTER_BUTTON_CLASS,
            selected === severity ? phantomDesign.severity[severity].surface : IDLE_FILTER_CLASS,
          ].join(' ')}
        >
          {severityLabel(severity)}
        </button>
      ))}
    </div>
  )
}

function FindingGroup({
  title,
  findings,
  delayMs,
  onCitationClick,
}: Readonly<{
  title: string
  findings: readonly AnyFinding[]
  delayMs: number
  onCitationClick: CitationHandler
}>): JSX.Element {
  return (
    <details
      open
      style={{ animationDelay: `${delayMs}ms` }}
      className="phantom-accordion animate-phantom-fade-in-up rounded-phantom-card border border-phantom-line bg-phantom-surface transition-phantom duration-phantom-base hover:border-phantom-accent/40"
    >
      <summary className="group flex min-w-0 cursor-pointer select-none items-center justify-between gap-2 rounded-phantom-card p-3 hover:bg-phantom-accent-soft/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-phantom-focus">
        <span className="min-w-0 flex-1 break-words text-sm font-semibold leading-5 text-phantom-ink transition-colors duration-phantom-base group-hover:text-phantom-accent-text">
          {title}
        </span>
        <StatusPill>{findings.length}</StatusPill>
        <ChevronDown className="phantom-accordion-chevron h-4 w-4 shrink-0 text-phantom-subtle" />
      </summary>
      <div className="space-y-2 border-t border-phantom-line p-3">
        {findings.map((entry) => (
          <FindingCard key={findingKey(entry)} entry={entry} onCitationClick={onCitationClick} />
        ))}
      </div>
    </details>
  )
}

interface FindingsViewProps {
  readonly report: BackendAuditReport
  readonly onCitationClick: CitationHandler
}

export default function FindingsView({ report, onCitationClick }: FindingsViewProps): JSX.Element {
  const [severityFilter, setSeverityFilter] = useState<BackendRiskSeverity | null>(null)
  const findings = listFindings(report).filter(
    ({ finding }) => severityFilter === null || finding.severity === severityFilter,
  )
  const groups = [...ALL_AGENT_IDS, null].map((agentId) => ({
    title: agentId === null ? 'Nincs ügynök' : AGENT_LABELS[agentId],
    findings: findings.filter((entry) => findingAgentId(entry) === agentId),
  }))

  return (
    <div className="space-y-3 animate-phantom-fade-in">
      <SummaryBanner report={report} />

      <div className="grid grid-cols-[repeat(auto-fit,minmax(max(12.5rem,30%),1fr))] gap-2">
        <MetricCard
          icon={AlertCircle}
          label="Konzisztencia hibák"
          value={String(report.consistency_errors.length)}
        />
        <MetricCard
          icon={BarChart2}
          label="Benchmark kockázatok"
          value={String(report.benchmark_risks.length)}
          delayMs={70}
        />
        <MetricCard
          icon={ClipboardList}
          label="Hiányzó elemek"
          value={String(report.missing_elements.length)}
          delayMs={140}
        />
      </div>

      <SeverityFilter selected={severityFilter} onSelect={setSeverityFilter} />

      <div className="space-y-2">
        {groups.map(
          (group, index) =>
            group.findings.length > 0 && (
              <FindingGroup
                key={group.title}
                {...group}
                delayMs={300 + index * 60}
                onCitationClick={onCitationClick}
              />
            ),
        )}
      </div>

      {findings.length === 0 && (
        <EmptyPanel
          icon={SearchCheck}
          title={
            severityFilter
              ? `${severityLabel(severityFilter)} szinthez nincs találat`
              : 'Nincs találat'
          }
          description={
            severityFilter
              ? 'Nincs olyan megállapítás, ami megfelel a kiválasztott súlyossági szintnek.'
              : 'Jelenleg nincs megjeleníthető megállapítás.'
          }
        />
      )}
    </div>
  )
}
