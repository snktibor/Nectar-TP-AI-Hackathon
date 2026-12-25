import { useState, type ChangeEvent, type DragEvent } from 'react'
import { Upload } from 'lucide-react'
import { ACCEPTED_FILE_TYPES } from '../../lib/fileSelection'
import { REQUIRED_DOCUMENT_COUNT } from '../../lib/requiredDocuments'

interface UploadDropZoneProps {
  readonly hint: string
  /** Set when no more files can be added. */
  readonly isLocked: boolean
  readonly onFiles: (files: readonly File[]) => void
}

export default function UploadDropZone({
  hint,
  isLocked,
  onFiles,
}: UploadDropZoneProps): JSX.Element {
  const [isDragOver, setIsDragOver] = useState(false)

  function handleDragOver(event: DragEvent): void {
    event.preventDefault()
    setIsDragOver(!isLocked)
  }

  function handleDrop(event: DragEvent): void {
    event.preventDefault()
    setIsDragOver(false)
    if (!isLocked && event.dataTransfer.files.length > 0) onFiles([...event.dataTransfer.files])
  }

  function handleChange(event: ChangeEvent<HTMLInputElement>): void {
    const files = [...(event.target.files ?? [])]
    // Without this, choosing the same file again would not fire another event.
    event.target.value = ''
    if (files.length > 0) onFiles(files)
  }

  let stateClassName =
    'cursor-pointer border-phantom-line bg-phantom-surface-muted hover:border-phantom-accent hover:bg-phantom-accent-soft'
  if (isLocked) {
    stateClassName = 'cursor-not-allowed border-phantom-line bg-phantom-surface-muted opacity-75'
  } else if (isDragOver) {
    stateClassName =
      'cursor-pointer scale-[1.01] border-phantom-accent bg-phantom-accent-soft ring-1 ring-phantom-accent/25'
  }

  return (
    <label
      title={
        isLocked
          ? `Maximum ${REQUIRED_DOCUMENT_COUNT} fájl tölthető fel. Törölj egyet, ha újat szeretnél kiválasztani.`
          : undefined
      }
      onDragOver={handleDragOver}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={handleDrop}
      className={[
        'group relative mt-4 flex flex-col items-center justify-center gap-4 rounded-phantom-card border border-dashed p-5 text-center transition-phantom duration-phantom-base animate-phantom-fade-in-up has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-phantom-focus max-[359px]:p-4 sm:p-6',
        stateClassName,
      ].join(' ')}
    >
      <input
        id="document-ingest-files"
        type="file"
        multiple
        accept={ACCEPTED_FILE_TYPES}
        disabled={isLocked}
        onChange={handleChange}
        className="sr-only"
      />
      <span
        className={[
          'flex h-14 w-14 items-center justify-center rounded-phantom-card bg-phantom-surface ring-1 ring-phantom-line transition-phantom duration-phantom-base',
          isLocked
            ? 'text-phantom-subtle'
            : 'text-phantom-accent group-hover:ring-phantom-accent/35',
          isDragOver ? 'animate-phantom-pulse-ring' : '',
        ].join(' ')}
      >
        <Upload
          className={[
            'h-7 w-7 transition-transform duration-phantom-base',
            isDragOver ? '-translate-y-0.5 scale-110' : '',
          ].join(' ')}
        />
      </span>
      <span>
        <span
          className={[
            'block text-sm font-semibold',
            isLocked ? 'text-phantom-subtle' : 'text-phantom-ink',
          ].join(' ')}
        >
          {isDragOver
            ? 'Engedd el itt a dokumentumokat'
            : 'Húzd ide a dokumentumokat, vagy kattints'}
        </span>
        <span className="mt-1 block text-xs leading-5 text-phantom-muted">{hint}</span>
      </span>
    </label>
  )
}
