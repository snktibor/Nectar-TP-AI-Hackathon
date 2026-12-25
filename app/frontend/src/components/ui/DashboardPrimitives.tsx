import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'

export type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger'

const toneClasses: Readonly<Record<Tone, string>> = {
  neutral: 'bg-phantom-surface-muted text-phantom-muted ring-phantom-line',
  accent: 'bg-phantom-accent-soft text-phantom-accent-text ring-phantom-accent/20',
  success: 'bg-phantom-success-soft text-phantom-success-text ring-phantom-success-border',
  warning:
    'bg-phantom-severity-medium-soft text-phantom-severity-medium-text ring-phantom-severity-medium-border',
  danger: 'bg-phantom-danger-soft text-phantom-danger-text ring-phantom-danger-border',
}

interface StatusPillProps {
  readonly tone?: Tone
  readonly icon?: LucideIcon
  /** Moving stripes for a state that waits for the user. */
  readonly isStriped?: boolean
  readonly children: ReactNode
}

export function StatusPill({
  tone = 'neutral',
  icon: Icon,
  isStriped = false,
  children,
}: StatusPillProps): JSX.Element {
  return (
    <span
      className={[
        'relative inline-flex h-7 shrink-0 items-center gap-1.5 overflow-hidden rounded-full px-2.5 text-xs font-semibold leading-none whitespace-nowrap tabular-nums ring-1 ring-inset max-[359px]:h-6 max-[359px]:px-2 max-[359px]:text-[11px]',
        toneClasses[tone],
      ].join(' ')}
    >
      {isStriped && (
        <span aria-hidden="true" className="phantom-progress-stripes absolute inset-0 opacity-25" />
      )}
      {Icon && <Icon className="h-3.5 w-3.5 animate-phantom-pulse-soft" aria-hidden="true" />}
      <span className="relative">{children}</span>
    </span>
  )
}

interface MetricCardProps {
  readonly label: string
  readonly value: string
  readonly icon: LucideIcon
  readonly delayMs?: number
}

export function MetricCard({
  label,
  value,
  icon: Icon,
  delayMs = 0,
}: MetricCardProps): JSX.Element {
  return (
    <div
      style={{ animationDelay: `${delayMs}ms` }}
      className="group min-w-0 rounded-phantom-control border border-phantom-line bg-phantom-surface p-3 transition-phantom duration-phantom-base animate-phantom-fade-in-up hover:border-phantom-line-strong hover:bg-phantom-accent-soft/15 max-[359px]:p-2.5 sm:p-4"
    >
      <div className="flex min-w-0 items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="break-words text-xs font-semibold uppercase leading-4 tracking-[0.08em] text-phantom-subtle">
            {label}
          </p>
          <p className="mt-2 break-words text-xl font-semibold leading-7 text-phantom-ink max-[359px]:text-lg max-[359px]:leading-6 sm:text-2xl sm:leading-8">
            {value}
          </p>
        </div>
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-phantom-control bg-phantom-surface text-phantom-muted ring-1 ring-inset ring-phantom-line max-[359px]:h-8 max-[359px]:w-8">
          <Icon className="h-4 w-4" />
        </div>
      </div>
    </div>
  )
}

interface EmptyPanelProps {
  readonly icon: LucideIcon
  readonly title: string
  readonly description: string
}

export function EmptyPanel({ icon: Icon, title, description }: EmptyPanelProps): JSX.Element {
  return (
    <div className="flex min-h-[13rem] flex-col items-center justify-center rounded-phantom-card border border-dashed border-phantom-line bg-phantom-surface-muted p-6 text-center animate-phantom-fade-in">
      <div className="flex h-12 w-12 items-center justify-center rounded-phantom-control bg-phantom-surface text-phantom-accent ring-1 ring-phantom-line animate-phantom-bounce-in">
        <Icon className="h-7 w-7 animate-phantom-pulse-soft" />
      </div>
      <h3 className="mt-5 text-lg font-semibold text-phantom-ink">{title}</h3>
      <p className="mt-2 max-w-xl text-sm leading-6 text-phantom-muted">{description}</p>
    </div>
  )
}

interface SpinnerProps {
  readonly className?: string
}

export function Spinner({ className = 'h-5 w-5' }: SpinnerProps): JSX.Element {
  return (
    <span
      aria-hidden="true"
      className={`force-spin block shrink-0 animate-spin rounded-full border-2 border-phantom-accent border-t-transparent ${className}`}
    />
  )
}

interface ProgressBarProps {
  /** Without a label the bar only decorates a value that is written next to it. */
  readonly label?: string
  /** 0-100 */
  readonly value: number
  readonly className: string
  readonly isStriped?: boolean
}

export function ProgressBar({
  label,
  value,
  className,
  isStriped = false,
}: ProgressBarProps): JSX.Element {
  const percent = Math.max(0, Math.min(Math.round(value), 100))
  return (
    <div
      {...(label === undefined
        ? { 'aria-hidden': true }
        : {
            role: 'progressbar',
            'aria-label': label,
            'aria-valuemin': 0,
            'aria-valuemax': 100,
            'aria-valuenow': percent,
          })}
      className={`overflow-hidden rounded-full ${className}`}
    >
      <div
        className={[
          'h-full rounded-full bg-phantom-accent transition-[width] duration-700 ease-out',
          isStriped ? 'phantom-progress-stripes' : '',
        ].join(' ')}
        style={{ width: `${percent}%` }}
      />
    </div>
  )
}

interface MessagePanelProps {
  readonly icon: LucideIcon
  readonly title: string
  readonly children: ReactNode
}

/** Centered notice that replaces content which could not be loaded. */
export function MessagePanel({ icon: Icon, title, children }: MessagePanelProps): JSX.Element {
  return (
    <div
      role="alert"
      className="flex h-full min-h-[18rem] items-center justify-center p-4 animate-phantom-fade-in"
    >
      <div className="w-full max-w-sm rounded-phantom-card border border-phantom-line bg-phantom-surface p-5 text-center">
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-phantom-control bg-phantom-danger-soft text-phantom-danger-text ring-1 ring-phantom-danger-border">
          <Icon className="h-5 w-5" aria-hidden="true" />
        </div>
        <p className="mt-4 text-sm font-semibold text-phantom-ink">{title}</p>
        {children}
      </div>
    </div>
  )
}
