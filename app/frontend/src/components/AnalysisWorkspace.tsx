import { useState, type KeyboardEvent } from 'react'
import { Play, RotateCcw, Sparkles, X } from 'lucide-react'
import { phantomDesign } from '../design-system/phantomDesign'
import type { AuditRun } from '../hooks/useAuditRun'
import type { AgentId, BackendAuditReport, WorkspacePhase } from '../lib/backendAudit'
import type { CitationTarget } from '../types/viewer'
import AgentStatusStrip from './AgentStatusStrip'
import AgentRunsView from './analysis/AgentRunsView'
import FindingsView from './analysis/FindingsView'
import ProgressView from './analysis/ProgressView'
import TelemetryView from './analysis/TelemetryView'
import WorkspaceSkeleton from './analysis/WorkspaceSkeleton'
import { StatusPill, type Tone } from './ui/DashboardPrimitives'

const PHASE_PILLS: Readonly<Record<WorkspacePhase, { label: string; tone: Tone }>> = {
  empty: { label: 'Feltöltésre vár', tone: 'neutral' },
  blocked: { label: 'Hiányos feltöltés', tone: 'warning' },
  ready: { label: 'Indításra kész', tone: 'neutral' },
  starting: { label: 'AI analízis folyamatban', tone: 'accent' },
  polling: { label: 'AI analízis folyamatban', tone: 'accent' },
  completed: { label: 'Analízis kész', tone: 'success' },
  failed: { label: 'Hiba', tone: 'danger' },
}

const TABS = [
  { id: 'findings', label: 'Megállapítások' },
  { id: 'agent_runs', label: 'Ügynök futtatások' },
  { id: 'telemetry', label: 'Telemetria' },
] as const

type TabId = (typeof TABS)[number]['id']

const HEADER_BUTTON_CLASS = `${phantomDesign.components.buttonQuiet} min-h-8 gap-1 px-2.5 py-1`

function ReportTabList({
  activeTab,
  onSelect,
}: Readonly<{ activeTab: TabId; onSelect: (tab: TabId) => void }>): JSX.Element {
  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
    if (step === undefined) return

    const index = TABS.findIndex((tab) => tab.id === activeTab)
    const nextTab = TABS[(index + step + TABS.length) % TABS.length]
    onSelect(nextTab.id)
    document.getElementById(`report-tab-${nextTab.id}`)?.focus()
  }

  return (
    <div
      role="tablist"
      aria-label="Riport nézetek"
      onKeyDown={handleKeyDown}
      className="flex min-w-0 flex-wrap gap-1.5 animate-phantom-fade-in-up"
      style={{ animationDelay: '140ms' }}
    >
      {TABS.map((tab) => (
        <button
          key={tab.id}
          id={`report-tab-${tab.id}`}
          type="button"
          role="tab"
          aria-selected={activeTab === tab.id}
          aria-controls="report-tab-panel"
          tabIndex={activeTab === tab.id ? 0 : -1}
          onClick={() => onSelect(tab.id)}
          className={[
            phantomDesign.components.analysisSubTabBase,
            activeTab === tab.id
              ? phantomDesign.components.analysisSubTabActive
              : phantomDesign.components.analysisSubTabIdle,
          ].join(' ')}
        >
          {tab.label}
        </button>
      ))}
    </div>
  )
}

function CompletedReport({
  report,
  onCitationClick,
}: Readonly<{
  report: BackendAuditReport
  onCitationClick: (target: CitationTarget) => void
}>): JSX.Element {
  const [activeTab, setActiveTab] = useState<TabId>('findings')
  const toolCalls: Partial<Record<AgentId, number>> = Object.fromEntries(
    report.agent_runs.map((run) => [run.agent_id, run.tool_calls]),
  )

  return (
    <div className="min-w-0 space-y-3">
      <AgentStatusStrip
        statuses={Object.fromEntries(report.agent_runs.map((run) => [run.agent_id, run.status]))}
        toolCalls={toolCalls}
      />

      <ReportTabList activeTab={activeTab} onSelect={setActiveTab} />

      <div
        key={activeTab}
        id="report-tab-panel"
        role="tabpanel"
        aria-labelledby={`report-tab-${activeTab}`}
        className="animate-phantom-fade-in-up"
      >
        {activeTab === 'findings' && (
          <FindingsView report={report} onCitationClick={onCitationClick} />
        )}
        {activeTab === 'agent_runs' && <AgentRunsView runs={report.agent_runs} />}
        {activeTab === 'telemetry' && <TelemetryView runs={report.agent_runs} />}
      </div>
    </div>
  )
}

interface AnalysisWorkspaceProps {
  readonly phase: WorkspacePhase
  readonly audit: Pick<AuditRun, 'status' | 'report' | 'errorMessage'>
  readonly onCitationClick: (target: CitationTarget) => void
  readonly onStartAudit: () => void
  readonly onDismissError: () => void
}

export default function AnalysisWorkspace({
  phase,
  audit,
  onCitationClick,
  onStartAudit,
  onDismissError,
}: AnalysisWorkspaceProps): JSX.Element {
  const isBlocked = phase === 'blocked'
  const pill = PHASE_PILLS[phase]

  return (
    <section aria-label="Analízis" className={phantomDesign.components.scrollPanel}>
      <div className={phantomDesign.components.panelHeaderBar}>
        <div className="flex min-w-0 items-center gap-2">
          <span
            aria-hidden="true"
            className={[
              'h-6 w-1 shrink-0 rounded-full',
              isBlocked ? 'bg-phantom-severity-medium-border' : 'bg-phantom-accent/70',
            ].join(' ')}
          />
          <h2 className="min-w-0 break-words text-sm font-semibold text-phantom-ink">Analízis</h2>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <StatusPill tone={pill.tone} isStriped={isBlocked}>
            {pill.label}
          </StatusPill>
          {phase === 'failed' && (
            <button
              type="button"
              onClick={onDismissError}
              className={HEADER_BUTTON_CLASS}
              aria-label="Bezárás"
              title="Hibaüzenet bezárása"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Bezárás</span>
            </button>
          )}
        </div>
      </div>

      {phase === 'empty' && <WorkspaceSkeleton />}

      {phase === 'ready' && (
        <div className="flex items-start gap-3 rounded-phantom-card border border-phantom-line bg-phantom-surface-muted p-4 text-phantom-ink animate-phantom-fade-in-up">
          <span className={phantomDesign.components.iconBadge}>
            <Sparkles className="h-5 w-5 animate-phantom-pulse-soft" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold">Az analízis indításra kész</p>
            <p className="mt-1 text-xs leading-5 text-phantom-muted">
              Az 5 kötelező dokumentum elfogadva.
            </p>
            <button
              type="button"
              onClick={onStartAudit}
              className={`${HEADER_BUTTON_CLASS} mt-3`}
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Analízis indítása</span>
            </button>
          </div>
        </div>
      )}

      {phase === 'blocked' && (
        <div className={phantomDesign.components.dangerCard}>
          <p className="text-sm font-semibold">Nem indítható az analízis</p>
          <p className="mt-1 break-words text-xs">
            Töltsd fel és osztályozd helyesen mind az 5 kötelező kategóriát: Master File, Local File,
            Contract, Benchmark Study, Invoice.
          </p>
        </div>
      )}

      {(phase === 'starting' || phase === 'polling') && <ProgressView status={audit.status} />}

      {phase === 'failed' && (
        <div role="alert" className={phantomDesign.components.dangerCard}>
          <p className="text-sm font-semibold">Audit hiba</p>
          <p className="mt-1 text-sm">{audit.errorMessage}</p>
          <button type="button" onClick={onStartAudit} className={`${HEADER_BUTTON_CLASS} mt-3`}>
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Újrapróbálás</span>
          </button>
        </div>
      )}

      {phase === 'completed' && audit.report && (
        <CompletedReport report={audit.report} onCitationClick={onCitationClick} />
      )}
    </section>
  )
}
