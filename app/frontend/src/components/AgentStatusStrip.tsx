import { AlertCircle, CheckCircle2, Clock, LoaderCircle, type LucideIcon } from 'lucide-react'
import { phantomDesign } from '../design-system/phantomDesign'
import {
  AGENT_LABELS,
  ALL_AGENT_IDS,
  type AgentId,
  type AgentProgressStatus,
} from '../lib/backendAudit'

interface StatusDisplay {
  readonly label: string
  readonly icon: LucideIcon
  readonly iconClassName: string
  readonly cellClassName: string
}

const FAILED_DISPLAY = {
  icon: AlertCircle,
  iconClassName: 'animate-phantom-pulse-soft',
  cellClassName: phantomDesign.severity.critical.surface,
}

const STATUS_DISPLAY: Readonly<Record<AgentProgressStatus, StatusDisplay>> = {
  pending: {
    label: 'Várakozik',
    icon: Clock,
    iconClassName: 'opacity-40',
    cellClassName: 'border-phantom-line bg-phantom-surface-muted text-phantom-subtle',
  },
  running: {
    label: 'Fut…',
    icon: LoaderCircle,
    iconClassName: 'force-spin animate-spin',
    cellClassName: `ring-2 ring-phantom-severity-medium-border animate-phantom-pulse-soft ${phantomDesign.severity.medium.surface}`,
  },
  ok: {
    label: 'Kész',
    icon: CheckCircle2,
    iconClassName: 'animate-phantom-bounce-in',
    cellClassName: phantomDesign.severity.low.surface,
  },
  timeout: { ...FAILED_DISPLAY, label: 'Időtúllépés' },
  error: { ...FAILED_DISPLAY, label: 'Hiba' },
}

interface AgentStatusStripProps {
  /** Agents without a status have not started yet. */
  readonly statuses: Partial<Record<AgentId, AgentProgressStatus>>
  readonly toolCalls?: Partial<Record<AgentId, number>>
}

export default function AgentStatusStrip({
  statuses,
  toolCalls,
}: AgentStatusStripProps): JSX.Element {
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(max(8.5rem,30%),1fr))] gap-3 animate-phantom-fade-in">
      {ALL_AGENT_IDS.map((agentId, index) => {
        const status = statuses[agentId] ?? 'pending'
        const { label, icon: Icon, iconClassName, cellClassName } = STATUS_DISPLAY[status]
        return (
          <div
            key={agentId}
            style={{ animationDelay: `${index * 50}ms` }}
            className={[
              'min-w-0 overflow-hidden rounded-phantom-card border p-3 transition-phantom duration-phantom-base animate-phantom-fade-in-up hover:border-phantom-line-strong',
              cellClassName,
            ].join(' ')}
          >
            <div className="flex min-w-0 items-center gap-2">
              <Icon className={`h-3.5 w-3.5 shrink-0 ${iconClassName}`} />
              <span className="min-w-0 break-words text-[11px] font-semibold uppercase tracking-[0.05em]">
                {label}
              </span>
            </div>
            <p className="mt-1.5 break-words text-xs font-medium leading-tight">
              {AGENT_LABELS[agentId]}
            </p>
            {toolCalls?.[agentId] !== undefined && (
              <p className="mt-1 break-words text-[10px]">Eszközhívás: {toolCalls[agentId]}</p>
            )}
          </div>
        )
      })}
    </div>
  )
}
