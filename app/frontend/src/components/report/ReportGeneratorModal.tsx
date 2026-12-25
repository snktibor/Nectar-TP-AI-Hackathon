import { Check, Download, FileText, Loader2, RefreshCw, X } from 'lucide-react'
import { phantomDesign } from '../../design-system/phantomDesign'
import { useModalDialog } from '../../hooks/useModalDialog'
import { useReportFile, type ReportFile } from '../../hooks/useReportFile'
import type { BackendAuditReport } from '../../lib/backendAudit'
import { enterpriseReportFilename } from '../../lib/enterpriseReport'
import type { IngestedDocument } from '../../types/api'
import { ProgressBar } from '../ui/DashboardPrimitives'

/** The first three arrive with the report data, the last one is the drawing of the pages. */
const STEPS = [
  'Audit scope és finding adatok összeállítása',
  'Kockázati mátrixok és hőtérkép előállítása',
  'Pénzügyi kitettség és remediáció számítása',
  'Enterprise riport elrendezés véglegesítése',
]

const COMPLETED_STEPS: Readonly<Record<ReportFile['status'], number>> = {
  loading: 0,
  rendering: 3,
  ready: 4,
  failed: 0,
}

const ACTION_CLASS = `${phantomDesign.components.buttonBase} inline-flex max-w-xs items-center justify-center gap-2`

function StepList({ status }: Readonly<{ status: ReportFile['status'] }>): JSX.Element {
  const completedCount = COMPLETED_STEPS[status]
  return (
    <ol className="space-y-3">
      {STEPS.map((label, index) => {
        const isDone = index < completedCount
        return (
          <li key={label} className="flex min-w-0 items-center gap-3">
            <span
              className={[
                'flex h-6 w-6 shrink-0 items-center justify-center rounded-full ring-1 ring-phantom-accent transition-colors',
                isDone
                  ? 'bg-phantom-accent text-phantom-ink'
                  : 'bg-phantom-surface text-phantom-accent',
              ].join(' ')}
            >
              {isDone && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
              {!isDone && status !== 'failed' && (
                <Loader2 className="force-spin h-3.5 w-3.5 animate-spin" />
              )}
            </span>
            <span
              className={[
                'min-w-0 break-words text-sm',
                index <= completedCount ? 'text-phantom-ink' : 'text-phantom-muted',
              ].join(' ')}
            >
              {label}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

function ReportAction({
  file,
  downloadName,
}: Readonly<{ file: ReportFile; downloadName: string }>): JSX.Element {
  if (file.status === 'ready') {
    return (
      <a
        href={file.url}
        download={downloadName}
        className={`${ACTION_CLASS} ${phantomDesign.components.buttonPrimary}`}
      >
        <Download className="h-4 w-4" aria-hidden="true" />
        PDF letöltés
      </a>
    )
  }

  if (file.status === 'failed') {
    return (
      <>
        <p role="alert" className="max-w-md text-xs leading-5 text-phantom-danger-text">
          {file.message}
        </p>
        <button
          type="button"
          onClick={file.retry}
          className={`${ACTION_CLASS} ${phantomDesign.components.buttonPrimary}`}
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          Újrapróbálás
        </button>
      </>
    )
  }

  return (
    <button
      type="button"
      disabled
      className={`${ACTION_CLASS} ${phantomDesign.components.buttonPrimary}`}
    >
      <Loader2 className="force-spin h-4 w-4 animate-spin" aria-hidden="true" />
      Riport előkészítése...
    </button>
  )
}

interface ReportGeneratorModalProps {
  readonly report: BackendAuditReport
  /** The audited documents, which the report lists by name. */
  readonly documents: readonly IngestedDocument[]
  readonly onClose: () => void
}

export default function ReportGeneratorModal({
  report,
  documents,
  onClose,
}: ReportGeneratorModalProps): JSX.Element {
  const dialogRef = useModalDialog<HTMLDivElement>(onClose)
  const file = useReportFile(report.audit_task_id, documents)

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-3 py-4 sm:px-4 sm:py-6 lg:absolute lg:z-20">
      <button
        type="button"
        tabIndex={-1}
        aria-label="Riport ablak bezárása"
        className="absolute inset-0 z-0 bg-phantom-ink/50 backdrop-blur-sm"
        onClick={onClose}
      />

      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="report-modal-title"
        tabIndex={-1}
        className="relative z-10 max-h-full w-full max-w-2xl overflow-y-auto rounded-phantom-card border border-phantom-line bg-phantom-surface focus:outline-none"
      >
        <div className="flex items-start justify-between gap-3 border-b border-phantom-line bg-phantom-surface-muted px-6 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <span className={phantomDesign.components.iconBadge}>
              <FileText className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2
                id="report-modal-title"
                className="break-words text-base font-semibold text-phantom-ink"
              >
                Big4-szintű TP jelentés generálása
              </h2>
              <p className="break-all text-xs text-phantom-muted">
                20+ oldalas enterprise riport · Session {report.session_id.slice(0, 8)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Riport ablak bezárása"
            className={`${phantomDesign.components.buttonQuiet} h-8 w-8`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-6 py-6">
          <StepList status={file.status} />
          <ProgressBar
            label="Riport előkészítése"
            value={(COMPLETED_STEPS[file.status] / STEPS.length) * 100}
            className="mt-6 h-1.5 w-full bg-phantom-surface-muted"
          />
        </div>

        <div
          aria-live="polite"
          className="flex flex-col items-center gap-2.5 border-t border-phantom-line px-6 py-5 text-center"
        >
          <ReportAction file={file} downloadName={enterpriseReportFilename(report)} />
        </div>
      </div>
    </div>
  )
}
