import type { KeyboardEvent } from 'react'
import { AlertCircle, AlertTriangle, CheckCircle, CheckCircle2 } from 'lucide-react'
import {
  documentTypeLabel,
  formatBytes,
  formatConfidencePercent,
} from '../../lib/documentDisplay'
import type { IngestedDocument } from '../../types/api'
import ReplaceFileButton from './ReplaceFileButton'

const BADGE_CLASS =
  'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset'

function FindingCountBadge({ count }: Readonly<{ count: number }>): JSX.Element {
  return count > 0 ? (
    <span
      className={`${BADGE_CLASS} bg-phantom-danger-soft text-phantom-danger-text ring-phantom-danger-border`}
      title={`${count} megállapítás ehhez a dokumentumhoz`}
    >
      <AlertTriangle className="h-3 w-3" />
      {count}
    </span>
  ) : (
    <span
      className={`${BADGE_CLASS} bg-phantom-success-soft text-phantom-success-text ring-phantom-success-border`}
      title="Nincs megállapítás"
    >
      <CheckCircle2 className="h-3 w-3" />0
    </span>
  )
}

interface IngestedDocumentCardProps {
  readonly document: IngestedDocument
  /** Undefined while there is no audit report. */
  readonly findingCount: number | undefined
  /** Set when the document has to be replaced before the audit. */
  readonly onReplace?: () => void
  readonly onOpen: () => void
}

export default function IngestedDocumentCard({
  document,
  findingCount,
  onReplace,
  onOpen,
}: IngestedDocumentCardProps): JSX.Element {
  const isFailed = document.status === 'failed'
  // The backend keeps no file that it could not read, so there is nothing to open.
  const isSelectable = !isFailed && onReplace === undefined

  function handleKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      onOpen()
    }
  }

  return (
    <div
      {...(isSelectable
        ? { role: 'button', tabIndex: 0, onClick: onOpen, onKeyDown: handleKeyDown }
        : {})}
      className={[
        'flex items-start gap-2 rounded-phantom-control border p-3 transition-phantom duration-phantom-base',
        isSelectable
          ? 'cursor-pointer border-phantom-line bg-phantom-surface text-phantom-ink hover:border-phantom-accent/35 hover:bg-phantom-accent-soft/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-phantom-focus'
          : 'border-phantom-danger-border bg-phantom-danger-soft text-phantom-danger-text',
      ].join(' ')}
    >
      {isSelectable ? (
        <CheckCircle className="mt-0.5 h-5 w-5 shrink-0 text-phantom-success-text" />
      ) : (
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 animate-phantom-pulse-soft" />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <p className="break-all text-sm font-semibold" title={document.filename}>
              {document.filename}
            </p>
            {!isFailed && (
              <span
                className={`${BADGE_CLASS} bg-phantom-surface-muted text-phantom-muted ring-phantom-line`}
              >
                {documentTypeLabel(document.detected_type)}
              </span>
            )}
            {findingCount !== undefined && <FindingCountBadge count={findingCount} />}
          </div>
          {onReplace && <ReplaceFileButton filename={document.filename} onClick={onReplace} />}
        </div>

        {isFailed ? (
          <p className="mt-1 text-xs">Feldolgozás meghiúsult.</p>
        ) : (
          <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-phantom-muted">
            <span>{document.page_count} oldal</span>
            <span>{document.chunk_count} részlet</span>
            <span>{formatBytes(document.size_bytes)}</span>
            <span>{formatConfidencePercent(document.confidence)}% bizalom</span>
          </div>
        )}
      </div>
    </div>
  )
}
