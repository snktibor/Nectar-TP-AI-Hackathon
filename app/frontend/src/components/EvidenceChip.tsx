import type { BackendEvidenceChunk } from '../lib/backendAudit'
import { formatEvidencePage } from '../lib/citations'
import { baseFilename } from '../lib/filenames'

interface EvidenceChipProps {
  readonly chunk: BackendEvidenceChunk
  readonly isCrossDoc: boolean
  readonly onClick: () => void
}

export default function EvidenceChip({ chunk, isCrossDoc, onClick }: EvidenceChipProps): JSX.Element {
  const filename = baseFilename(chunk.filename)
  const pageLabel = formatEvidencePage(chunk.page)

  return (
    <button
      type="button"
      title={chunk.quote ?? `${filename} · ${pageLabel} · #${chunk.chunk_index}`}
      onClick={onClick}
      className={[
        'inline-flex min-h-6 max-w-full flex-wrap items-center gap-1 rounded-phantom-control px-2 py-0.5 text-left text-[11px] font-medium ring-1 ring-inset',
        'transition-phantom duration-phantom-base hover:bg-phantom-accent-soft/65 hover:text-phantom-accent-text hover:ring-phantom-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-phantom-focus',
        isCrossDoc
          ? 'bg-phantom-accent-soft text-phantom-accent-text ring-phantom-accent/30'
          : 'bg-phantom-surface-muted text-phantom-muted ring-phantom-line',
      ].join(' ')}
    >
      <span className="break-all">{filename}</span>
      <span aria-hidden="true">·</span>
      <span className="shrink-0">{pageLabel}</span>
      <span aria-hidden="true">·</span>
      <span className="shrink-0">#{chunk.chunk_index}</span>
    </button>
  )
}
