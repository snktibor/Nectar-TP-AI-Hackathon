import { CheckCircle2, FileText, FileType2, X } from 'lucide-react'
import { phantomDesign } from '../../design-system/phantomDesign'
import { formatBytes } from '../../lib/documentDisplay'
import { REQUIRED_DOCUMENT_COUNT } from '../../lib/requiredDocuments'
import { StatusPill } from '../ui/DashboardPrimitives'
import RevealOnScroll from '../ui/RevealOnScroll'
import ReplaceFileButton from './ReplaceFileButton'

interface SelectedFileListProps {
  readonly files: readonly File[]
  readonly pendingSlots: readonly number[]
  readonly hasError: boolean
  readonly isUploading: boolean
  readonly onReplace: (slot: number) => void
  readonly onRemove: (slot: number) => void
}

export default function SelectedFileList({
  files,
  pendingSlots,
  hasError,
  isUploading,
  onReplace,
  onRemove,
}: SelectedFileListProps): JSX.Element {
  const missingCount = REQUIRED_DOCUMENT_COUNT - files.length

  return (
    <div className="space-y-2 animate-phantom-fade-in-up">
      <div className={phantomDesign.components.panelHeaderBar}>
        <div className="flex min-w-0 items-center gap-2">
          <span aria-hidden="true" className="h-6 w-1 shrink-0 rounded-full bg-phantom-accent/70" />
          <p className="min-w-0 break-words text-sm font-semibold text-phantom-ink">
            Kiválasztva: {files.length}/{REQUIRED_DOCUMENT_COUNT}
          </p>
        </div>
        {missingCount === 0 ? (
          <StatusPill tone="success" icon={CheckCircle2}>
            Készen áll
          </StatusPill>
        ) : (
          <StatusPill tone="warning">{`Még ${missingCount} hiányzik`}</StatusPill>
        )}
      </div>

      {files.map((file, slot) => {
        const isPdf = file.name.toLowerCase().endsWith('.pdf')
        const FileIcon = isPdf ? FileText : FileType2
        return (
          <RevealOnScroll
            key={file.name}
            delayMs={slot * 55}
            className={[
              'group flex items-center gap-3 rounded-phantom-control border p-3',
              hasError
                ? 'border-phantom-danger-border bg-phantom-danger-soft text-phantom-danger-text'
                : 'border-phantom-line bg-phantom-surface text-phantom-ink hover:border-phantom-accent/40 hover:bg-phantom-accent-soft/30',
            ].join(' ')}
          >
            <div
              className={[
                'flex h-9 w-9 shrink-0 items-center justify-center rounded-phantom-control ring-1',
                isPdf
                  ? 'bg-phantom-danger-soft text-phantom-danger-text ring-phantom-danger-border'
                  : 'bg-phantom-surface-muted text-phantom-muted ring-phantom-line',
              ].join(' ')}
            >
              <FileIcon className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="break-all text-sm font-medium" title={file.name}>
                {file.name}
              </p>
              <p className="text-xs text-phantom-muted">{formatBytes(file.size)}</p>
            </div>
            {!isUploading && (
              <div className="flex shrink-0 items-center gap-1">
                {pendingSlots.includes(slot) && (
                  <ReplaceFileButton filename={file.name} onClick={() => onReplace(slot)} />
                )}
                <button
                  type="button"
                  onClick={() => onRemove(slot)}
                  className="shrink-0 rounded-phantom-control p-2 text-phantom-subtle transition-phantom duration-phantom-base hover:bg-phantom-danger-soft hover:text-phantom-danger-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-phantom-focus"
                  aria-label={`Eltávolítás: ${file.name}`}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}
          </RevealOnScroll>
        )
      })}
    </div>
  )
}
