import { formatStageLabel, type BackendAuditStatusResponse } from '../../lib/backendAudit'
import AgentStatusStrip from '../AgentStatusStrip'
import { ProgressBar, Spinner } from '../ui/DashboardPrimitives'

interface ProgressViewProps {
  /** Null until the first status arrives from the backend. */
  readonly status: BackendAuditStatusResponse | null
}

export default function ProgressView({ status }: ProgressViewProps): JSX.Element {
  const progress = status?.progress ?? 0

  return (
    <section className="space-y-3 animate-phantom-fade-in">
      <div className="rounded-phantom-card border border-phantom-line bg-phantom-surface p-4 animate-phantom-progress-glow">
        <div className="flex items-start gap-3">
          <Spinner className="mt-0.5 h-5 w-5" />
          <div className="min-w-0 flex-1">
            <p
              aria-live="polite"
              className="text-sm font-semibold text-phantom-ink animate-phantom-fade-in-up"
            >
              {status ? formatStageLabel(status.stage) : 'Audit indítás'}
            </p>
            <ProgressBar
              label="Analízis előrehaladása"
              value={progress}
              isStriped
              className="mt-3 h-2 bg-phantom-surface-muted ring-1 ring-phantom-line"
            />
            <p className="mt-2 text-xs font-semibold text-phantom-subtle tabular-nums">
              {progress}%
            </p>
          </div>
        </div>
      </div>

      <AgentStatusStrip statuses={status?.agent_progress ?? {}} />
    </section>
  )
}
