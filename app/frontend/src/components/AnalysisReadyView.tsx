import {
  AlertCircle,
  BarChart2,
  ClipboardList,
  Cpu,
  DatabaseZap,
  type LucideIcon,
} from 'lucide-react'
import { phantomDesign } from '../design-system/phantomDesign'
import { buildExecutiveStats } from '../lib/analysisInsights'
import type { ExposureEstimate } from '../lib/auditRun'
import { formatHuf, type BackendAuditReport } from '../lib/backendAudit'
import { REQUIRED_DOCUMENT_COUNT } from '../lib/requiredDocuments'

interface StatTile {
  readonly icon: LucideIcon
  readonly label: string
  readonly hint: string
  readonly value: string
  readonly className: string
}

function describeExposure(exposure: ExposureEstimate): string {
  if (exposure.status === 'ready') {
    // Plain spaces let a long amount wrap, but only between its groups of digits.
    return formatHuf(exposure.maxTotalHuf).replace(/\s/g, ' ')
  }
  return exposure.status === 'loading' ? 'Betöltés…' : 'Nincs adat'
}

function buildTiles(
  report: BackendAuditReport,
  exposure: ExposureEstimate,
  successfulDocumentCount: number,
): StatTile[] {
  const stats = buildExecutiveStats(report)
  return [
    {
      icon: AlertCircle,
      label: 'Becsült NAV-kitettség',
      hint: 'Legrosszabb eset, a PDF riport végösszege',
      value: describeExposure(exposure),
      className: 'border-phantom-accent/30 bg-phantom-accent-soft text-phantom-accent-text',
    },
    {
      icon: ClipboardList,
      label: 'Összes megállapítás',
      hint: 'Konzisztencia + benchmark + teljesség',
      value: stats.totalFindings.toLocaleString('hu-HU'),
      className: 'border-phantom-line bg-phantom-surface-muted text-phantom-ink',
    },
    {
      icon: BarChart2,
      label: 'IQR feletti eltérés',
      hint: 'Legnagyobb benchmark túllépés',
      value:
        stats.benchmarkOvershootPercent === null
          ? '0,0%'
          : `+${stats.benchmarkOvershootPercent.toFixed(1).replace('.', ',')}%`,
      className: phantomDesign.severity.high.surface,
    },
    {
      icon: AlertCircle,
      label: 'Kritikus finding',
      hint: 'Azonnali beavatkozást igényel',
      value: stats.criticalCount.toLocaleString('hu-HU'),
      className: phantomDesign.severity.critical.surface,
    },
    {
      icon: Cpu,
      label: 'Sikeres ágens futás',
      hint: 'Lefutott ügynökök aránya',
      value: `${stats.successfulAgentRuns}/${stats.totalAgentRuns}`,
      className: phantomDesign.severity.low.surface,
    },
    {
      icon: DatabaseZap,
      label: 'Vizsgált dokumentumok',
      hint: 'Kötelező kategóriák lefedettsége',
      value: `${successfulDocumentCount}/${REQUIRED_DOCUMENT_COUNT}`,
      className: phantomDesign.severity.medium.surface,
    },
  ]
}

interface AnalysisReadyViewProps {
  readonly report: BackendAuditReport | null
  readonly exposure: ExposureEstimate
  readonly successfulDocumentCount: number
}

export default function AnalysisReadyView({
  report,
  exposure,
  successfulDocumentCount,
}: AnalysisReadyViewProps): JSX.Element {
  return (
    <section className={phantomDesign.components.panel}>
      <div className={phantomDesign.components.contentCardMuted}>
        <h2 className="text-lg font-semibold leading-7 text-phantom-ink">
          {report ? 'Analízis eredmény összefoglaló' : 'Analízis után elérhető'}
        </h2>
        <p className="mt-2 text-sm leading-6 text-phantom-muted">
          {report
            ? 'A kulcs mutatók valós auditadatokból számolva, vezetői áttekintéshez.'
            : 'Ez a funkció az analízis elkészítése után válik elérhetővé.'}
        </p>

        {report && (
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
            {buildTiles(report, exposure, successfulDocumentCount).map(
              ({ icon: Icon, label, hint, value, className }) => (
                <article
                  key={label}
                  className={`rounded-phantom-control border px-4 py-3 ${className}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold uppercase tracking-[0.05em]">{label}</p>
                      <p className="mt-0.5 break-words text-[11px]">{hint}</p>
                    </div>
                    <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-phantom-control border border-phantom-line bg-phantom-surface/80">
                      <Icon className="h-4 w-4 opacity-80" />
                    </span>
                  </div>
                  <p className="mt-3 text-2xl font-bold tabular-nums">{value}</p>
                </article>
              ),
            )}
          </div>
        )}
      </div>
    </section>
  )
}
