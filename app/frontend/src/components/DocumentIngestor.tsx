import { useEffect, useRef, type ChangeEvent } from 'react'
import { AlertCircle, FileUp, Loader2 } from 'lucide-react'
import { phantomDesign } from '../design-system/phantomDesign'
import type { DocumentIngest } from '../hooks/useDocumentIngest'
import { ACCEPTED_FILE_TYPES, DUPLICATE_FILE_MESSAGE } from '../lib/fileSelection'
import { REQUIRED_DOCUMENT_COUNT } from '../lib/requiredDocuments'
import IngestResults from './ingest/IngestResults'
import SelectedFileList from './ingest/SelectedFileList'
import UploadDropZone from './ingest/UploadDropZone'
import { StatusPill } from './ui/DashboardPrimitives'

const UPLOAD_HINT = `PDF vagy DOCX, max 50 MB / fájl. Pontosan ${REQUIRED_DOCUMENT_COUNT} dokumentum szükséges.`
const REPLACEMENT_HINT =
  'Cserélendő fájlok vannak. Dobd be az új fájlokat, a rendszer automatikusan behelyettesíti őket.'
const DUPLICATE_MESSAGE_DURATION_MS = 3000

interface DocumentIngestorProps {
  readonly ingest: DocumentIngest
  readonly findingCounts: Readonly<Record<string, number>> | null
  readonly onOpenDocument: (filename: string) => void
}

export default function DocumentIngestor({
  ingest,
  findingCounts,
  onOpenDocument,
}: DocumentIngestorProps): JSX.Element {
  const { phase, files, pendingSlots, message, dismissMessage } = ingest
  const replacementInputRef = useRef<HTMLInputElement>(null)
  const replacementSlotRef = useRef(0)

  const isUploading = phase === 'uploading'
  const isCollecting = phase === 'selecting' || phase === 'error'
  const needsReplacement = pendingSlots.length > 0
  const hasAllFiles = files.length === REQUIRED_DOCUMENT_COUNT

  useEffect(() => {
    if (message !== DUPLICATE_FILE_MESSAGE) return undefined
    const timeoutId = setTimeout(dismissMessage, DUPLICATE_MESSAGE_DURATION_MS)
    return () => clearTimeout(timeoutId)
  }, [message, dismissMessage])

  function chooseReplacement(slot: number): void {
    replacementSlotRef.current = slot
    replacementInputRef.current?.click()
  }

  function handleReplacementChange(event: ChangeEvent<HTMLInputElement>): void {
    const [replacement] = event.target.files ?? []
    event.target.value = ''
    if (replacement) ingest.replaceFile(replacementSlotRef.current, replacement)
  }

  return (
    <section aria-label="Dokumentumok" className={phantomDesign.components.panel}>
      {isCollecting && files.length === 0 && (
        <div className={phantomDesign.components.contentCardMuted}>
          <div className="flex flex-col items-start gap-4 sm:flex-row sm:justify-between">
            <div className="min-w-0">
              <h2 className="text-lg font-semibold leading-7 text-phantom-ink max-[359px]:text-base">
                Dokumentum feltöltés
              </h2>
              <p className="mt-1 text-sm leading-6 text-phantom-muted max-[359px]:text-xs">
                {UPLOAD_HINT}
              </p>
            </div>
            <StatusPill>PDF / DOCX</StatusPill>
          </div>
        </div>
      )}

      {phase === 'done' ? (
        <IngestResults
          documents={ingest.documents}
          issues={ingest.issues}
          replaceableSlots={pendingSlots}
          findingCounts={findingCounts}
          onReplace={chooseReplacement}
          onOpenDocument={onOpenDocument}
          onRestart={ingest.restart}
        />
      ) : (
        files.length > 0 && (
          <SelectedFileList
            files={files}
            pendingSlots={pendingSlots}
            hasError={phase === 'error'}
            isUploading={isUploading}
            onReplace={chooseReplacement}
            onRemove={ingest.removeFile}
          />
        )
      )}

      {phase === 'replacing' && (
        <div
          role="status"
          className={`mt-4 rounded-phantom-card border p-4 animate-phantom-fade-in-down ${phantomDesign.severity.medium.surface}`}
        >
          <p className="text-sm font-semibold">Fájlcsere folyamatban</p>
          <p className="mt-1 text-xs">
            {`Még ${pendingSlots.length} hibás fájl cseréje szükséges. Az utolsó csere után automatikusan újraindul az osztályozás.`}
          </p>
        </div>
      )}

      {(isCollecting || needsReplacement) && (
        <UploadDropZone
          hint={needsReplacement ? REPLACEMENT_HINT : UPLOAD_HINT}
          isLocked={hasAllFiles && !needsReplacement}
          onFiles={ingest.addFiles}
        />
      )}
      <input
        ref={replacementInputRef}
        type="file"
        accept={ACCEPTED_FILE_TYPES}
        onChange={handleReplacementChange}
        className="hidden"
      />

      {message && (
        <div role="alert" className={`mt-4 ${phantomDesign.components.dangerCard}`}>
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 animate-phantom-pulse-soft" />
            <div className="min-w-0">
              <p className="text-sm font-semibold">Figyelmeztetés</p>
              <p className="mt-1 break-words text-xs">{message}</p>
            </div>
          </div>
        </div>
      )}

      {(isUploading || (isCollecting && files.length > 0)) && (
        <button
          type="button"
          onClick={ingest.submit}
          disabled={!hasAllFiles || isUploading}
          className={[
            phantomDesign.components.buttonBase,
            phantomDesign.components.buttonPrimary,
            'mt-4 flex items-center justify-center gap-2',
            isUploading ? 'animate-phantom-progress-glow' : '',
          ].join(' ')}
        >
          {isUploading ? (
            <>
              <Loader2 className="force-spin h-4 w-4 animate-spin" />
              AI analízis folyamatban...
            </>
          ) : (
            <>
              <FileUp className="h-4 w-4" />
              {`Beolvasás indítása (${files.length}/${REQUIRED_DOCUMENT_COUNT})`}
            </>
          )}
        </button>
      )}
    </section>
  )
}
