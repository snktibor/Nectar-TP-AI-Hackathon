import type { BackendRiskSeverity } from '../lib/backendAudit'

interface SeverityClasses {
  /** Soft background with matching text and border color. The border width is set by the user. */
  readonly surface: string
  /** Color of the left edge of a card. */
  readonly edge: string
}

const severity: Readonly<Record<BackendRiskSeverity, SeverityClasses>> = {
  critical: {
    surface:
      'border-phantom-severity-critical-border bg-phantom-severity-critical-soft text-phantom-severity-critical-text',
    edge: 'border-l-phantom-severity-critical-border',
  },
  high: {
    surface:
      'border-phantom-severity-high-border bg-phantom-severity-high-soft text-phantom-severity-high-text',
    edge: 'border-l-phantom-severity-high-border',
  },
  medium: {
    surface:
      'border-phantom-severity-medium-border bg-phantom-severity-medium-soft text-phantom-severity-medium-text',
    edge: 'border-l-phantom-severity-medium-border',
  },
  low: {
    surface:
      'border-phantom-severity-low-border bg-phantom-severity-low-soft text-phantom-severity-low-text',
    edge: 'border-l-phantom-severity-low-border',
  },
}

/** Shared class groups. Colors, radii and motion are tokens in the Tailwind config and index.css. */
export const phantomDesign = {
  severity,
  layout: {
    page: 'min-h-screen overflow-x-hidden bg-phantom-canvas text-phantom-ink antialiased',
    container:
      'w-full px-2 py-2 max-[359px]:px-1.5 max-[359px]:py-1.5 sm:px-3 sm:py-3 lg:px-4 lg:py-4',
  },
  components: {
    panel:
      'h-full min-w-0 rounded-phantom-card border border-phantom-line bg-phantom-surface p-4 animate-phantom-fade-in transition-phantom duration-phantom-base hover:border-phantom-line-strong max-[359px]:p-3 sm:p-5 lg:p-6',
    scrollPanel:
      'phantom-scrollbar-invisible h-full min-w-0 overflow-y-auto overflow-x-hidden rounded-phantom-card border border-phantom-line bg-phantom-surface p-4 animate-phantom-fade-in transition-phantom duration-phantom-base hover:border-phantom-line-strong max-[359px]:p-3 sm:p-5 lg:p-6',
    panelHeaderBar:
      'mb-4 flex min-h-14 flex-wrap items-center justify-between gap-3 rounded-phantom-control border border-phantom-line bg-phantom-surface-muted px-4 py-3 animate-phantom-fade-in-down transition-phantom duration-phantom-base hover:border-phantom-accent/20 hover:bg-phantom-accent-soft/15 max-[359px]:min-h-12 max-[359px]:px-3 max-[359px]:py-2.5',
    contentCardMuted:
      'w-full rounded-phantom-card border border-phantom-line bg-phantom-surface-muted p-5 animate-phantom-scale-in transition-phantom duration-phantom-base hover:border-phantom-accent/25 max-[359px]:p-3.5 sm:p-6',
    compactCard:
      'rounded-phantom-control border border-phantom-line bg-phantom-surface px-3 py-2.5 transition-phantom duration-phantom-base hover:border-phantom-accent/25 hover:bg-phantom-accent-soft/20 max-[359px]:px-2.5 max-[359px]:py-2',
    subtleCard:
      'rounded-phantom-card border border-phantom-line bg-phantom-surface-muted p-3 max-[359px]:p-2.5 sm:p-4',
    dangerCard:
      'rounded-phantom-card border border-phantom-danger-border bg-phantom-danger-soft p-4 text-phantom-danger-text animate-phantom-fade-in-down',
    iconBadge:
      'inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-phantom-control border border-phantom-accent/20 bg-phantom-accent-soft text-phantom-accent',
    tag: 'max-w-full break-words rounded-phantom-control bg-phantom-surface-muted px-1.5 py-0.5 font-mono text-xs text-phantom-muted ring-1 ring-phantom-line',
    analysisSubTabBase:
      'relative h-7 shrink-0 whitespace-nowrap rounded-phantom-control border px-3 text-xs font-medium transition-phantom duration-phantom-base hover:border-blue-300 hover:bg-blue-50/75 hover:text-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-0 max-[359px]:h-6 max-[359px]:px-2 max-[359px]:text-[11px]',
    analysisSubTabActive:
      'border-blue-300 bg-blue-50 text-blue-700 ring-1 ring-inset ring-blue-200',
    analysisSubTabIdle: 'border-blue-100 bg-blue-50/45 text-blue-700/85',
    buttonBase:
      'min-h-11 w-full rounded-phantom-control px-4 py-3 text-sm font-semibold transition-phantom duration-phantom-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-phantom-focus focus-visible:ring-offset-2 focus-visible:ring-offset-phantom-surface disabled:cursor-not-allowed',
    buttonPrimary:
      'border border-transparent bg-phantom-accent text-phantom-ink hover:bg-phantom-accent-hover active:bg-phantom-accent-pressed disabled:border-phantom-line disabled:bg-phantom-disabled disabled:text-phantom-muted',
    buttonQuiet:
      'inline-flex shrink-0 items-center justify-center rounded-phantom-control border border-phantom-line bg-phantom-surface-muted text-xs font-semibold text-phantom-muted transition-phantom duration-phantom-base hover:border-phantom-accent hover:bg-phantom-accent-soft/50 hover:text-phantom-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-phantom-focus',
  },
} as const
