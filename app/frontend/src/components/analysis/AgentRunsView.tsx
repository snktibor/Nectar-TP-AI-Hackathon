import { Cpu, SearchCheck } from 'lucide-react'
import { phantomDesign } from '../../design-system/phantomDesign'
import { describeErrorCode } from '../../lib/api'
import {
  AGENT_LABELS,
  formatDurationMs,
  type BackendAgentRunResult,
  type BackendAgentRunStatus,
} from '../../lib/backendAudit'
import { EmptyPanel, StatusPill, type Tone } from '../ui/DashboardPrimitives'

const STATUS_PILLS: Readonly<Record<BackendAgentRunStatus, { label: string; tone: Tone }>> = {
  ok: { label: 'Kész', tone: 'success' },
  timeout: { label: 'Időtúllépés', tone: 'warning' },
  error: { label: 'Hiba', tone: 'danger' },
}

function FindingCounts({ run }: Readonly<{ run: BackendAgentRunResult }>): JSX.Element {
  const consistency = run.consistency_errors.length
  const benchmark = run.benchmark_risks.length
  const missing = run.missing_elements.length
  const neutral = 'border-phantom-line bg-phantom-surface-muted'
  const counts = [
    {
      label: 'Konzisztencia',
      value: consistency,
      className: 'border-phantom-accent/20 bg-phantom-accent-soft text-phantom-accent-text',
    },
    { label: 'Benchmark', value: benchmark, className: phantomDesign.severity.high.surface },
    { label: 'Hiányzó', value: missing, className: `${neutral} text-phantom-muted` },
    {
      label: 'Összesen',
      value: consistency + benchmark + missing,
      className: `${neutral} text-phantom-ink`,
    },
  ]

  return (
    <div className="mt-2 grid grid-cols-2 gap-2">
      {counts.map(({ label, value, className }) => (
        <div
          key={label}
          className={`min-w-0 rounded-phantom-control border px-2.5 py-2 text-center ${className}`}
        >
          <p className="break-words text-[11px] font-medium">{label}</p>
          <p className="mt-0.5 text-sm font-semibold tabular-nums">{value}</p>
        </div>
      ))}
    </div>
  )
}

function AgentRunCard({
  run,
  delayMs,
}: Readonly<{ run: BackendAgentRunResult; delayMs: number }>): JSX.Element {
  const status = STATUS_PILLS[run.status]

  return (
    <article
      style={{ animationDelay: `${delayMs}ms` }}
      className="min-w-0 overflow-hidden rounded-phantom-card border border-phantom-line bg-phantom-surface p-4 animate-phantom-fade-in-up transition-phantom duration-phantom-base hover:border-phantom-accent/35 max-[359px]:p-3"
    >
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-phantom-control border border-phantom-line bg-phantom-surface-muted">
            <Cpu className="h-4 w-4 text-phantom-accent" />
          </span>
          <div className="min-w-0">
            <p className="min-w-0 break-words text-sm font-semibold leading-5 text-phantom-ink">
              {AGENT_LABELS[run.agent_id]}
            </p>
            <p className="mt-0.5 break-all font-mono text-[11px] text-phantom-subtle">
              {run.agent_id}
            </p>
          </div>
        </div>
        <StatusPill tone={status.tone}>{status.label}</StatusPill>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-2.5 xl:grid-cols-[minmax(0,0.68fr)_minmax(0,1.32fr)] xl:items-stretch">
        <section className="min-w-0 overflow-hidden rounded-phantom-control border border-phantom-line bg-phantom-surface-muted p-2.5 xl:h-full">
          <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-phantom-subtle">
            Futtatás meta
          </p>
          <dl className="mt-1.5 grid min-w-0 grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 text-[11px]">
            <dt className="font-medium text-phantom-subtle">Modell</dt>
            <dd className="min-w-0 break-all font-medium text-phantom-ink">{run.model}</dd>
            <dt className="font-medium text-phantom-subtle">Prompt</dt>
            <dd className="min-w-0 break-all font-medium text-phantom-ink">{run.prompt_version}</dd>
            <dt className="font-medium text-phantom-subtle">Időtartam</dt>
            <dd className="font-semibold tabular-nums text-phantom-ink">
              {formatDurationMs(run.started_at, run.finished_at)}
            </dd>
          </dl>
        </section>

        <section className="min-w-0 overflow-hidden rounded-phantom-control border border-phantom-line bg-phantom-surface p-3.5 xl:h-full">
          <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-phantom-subtle">
            Megállapítások
          </p>
          <FindingCounts run={run} />
        </section>
      </div>

      {run.error && (
        <p
          className={`mt-2.5 break-words rounded-phantom-control border px-3 py-2 text-xs ${phantomDesign.severity.critical.surface}`}
        >
          {run.error.code}: {describeErrorCode(run.error.code, 'Az ügynök hibával leállt.')}
        </p>
      )}
    </article>
  )
}

interface AgentRunsViewProps {
  readonly runs: readonly BackendAgentRunResult[]
}

export default function AgentRunsView({ runs }: AgentRunsViewProps): JSX.Element {
  if (runs.length === 0) {
    return (
      <EmptyPanel
        icon={SearchCheck}
        title="Nincs adat"
        description="Ügynök futtatási adatok nem elérhetők."
      />
    )
  }

  return (
    <div className="space-y-3">
      {runs.map((run, index) => (
        <AgentRunCard key={run.agent_id} run={run} delayMs={index * 70} />
      ))}
    </div>
  )
}
