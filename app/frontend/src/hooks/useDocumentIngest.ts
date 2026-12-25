import { useCallback, useMemo, useState } from 'react'
import { toUserFacingApiError } from '../lib/api'
import { discardDocumentSession, ingestDocuments } from '../lib/backendClient'
import { addFilesToSelection, replaceSelectedFile, type FileSelection } from '../lib/fileSelection'
import {
  findClassificationIssues,
  findReplaceableSlots,
  type ClassificationIssue,
} from '../lib/requiredDocuments'
import type { IngestedDocument, IngestResponse } from '../types/api'

/**
 * - `selecting`: the user collects the files
 * - `uploading`: the files are being processed
 * - `done`: the results of the current files are shown
 * - `replacing`: some of the files that need replacement are already replaced
 * - `error`: the upload failed, the files can be sent again
 */
type IngestPhase = 'selecting' | 'uploading' | 'done' | 'replacing' | 'error'

interface IngestState extends FileSelection {
  readonly phase: IngestPhase
  /** Results of the last successful ingest and the backend session that holds them. */
  readonly documents: readonly IngestedDocument[]
  readonly sessionId: string | null
}

export interface DocumentIngest extends IngestState {
  readonly issues: readonly ClassificationIssue[]
  readonly addFiles: (files: readonly File[]) => void
  readonly replaceFile: (slot: number, replacement: File) => void
  readonly removeFile: (slot: number) => void
  readonly submit: () => void
  readonly restart: () => void
  readonly dismissMessage: () => void
}

interface DocumentIngestOptions {
  readonly onIngested: (documents: readonly IngestedDocument[], sessionId: string) => void
  readonly onReset: () => void
}

const INITIAL_STATE: IngestState = {
  phase: 'selecting',
  files: [],
  pendingSlots: [],
  message: null,
  documents: [],
  sessionId: null,
}

/**
 * Holds the document set of the workspace. Every ingest sends the full set under a new
 * backend session, so replaced files cannot stay behind in the audit or in the index.
 */
export function useDocumentIngest({ onIngested, onReset }: DocumentIngestOptions): DocumentIngest {
  const [state, setState] = useState<IngestState>(INITIAL_STATE)
  const issues = useMemo(() => findClassificationIssues(state.documents), [state.documents])

  function update(changes: Partial<IngestState>): void {
    setState((current) => ({ ...current, ...changes }))
  }

  async function ingest(files: readonly File[]): Promise<void> {
    const sessionId = crypto.randomUUID()
    const previousSessionId = state.sessionId
    update({ phase: 'uploading', files, pendingSlots: [], message: null })

    let response: IngestResponse
    try {
      response = await ingestDocuments(sessionId, files)
    } catch (error) {
      // The earlier documents stay on screen, so only the new session is dropped.
      discardDocumentSession(sessionId)
      update({
        phase: 'error',
        message: toUserFacingApiError(error, 'A dokumentumok beolvasása sikertelen volt.'),
      })
      return
    }

    const { documents } = response
    update({
      phase: 'done',
      documents,
      sessionId,
      pendingSlots: findReplaceableSlots(findClassificationIssues(documents)),
    })
    if (previousSessionId !== null) discardDocumentSession(previousSessionId)
    onIngested(documents, sessionId)
  }

  function applySelection(selection: FileSelection): void {
    const isReplacing = state.phase === 'done' || state.phase === 'replacing'
    if (!isReplacing) {
      update({ ...selection, phase: 'selecting' })
    } else if (selection.pendingSlots.length === 0) {
      void ingest(selection.files)
    } else {
      const hasReplacedFile = selection.pendingSlots.length < state.pendingSlots.length
      update({ ...selection, phase: hasReplacedFile ? 'replacing' : state.phase })
    }
  }

  function restart(): void {
    if (state.sessionId !== null) discardDocumentSession(state.sessionId)
    setState(INITIAL_STATE)
    onReset()
  }

  function removeFile(slot: number): void {
    const files = state.files.filter((_, index) => index !== slot)
    if (files.length === 0) restart()
    else update({ phase: 'selecting', files, pendingSlots: [], message: null })
  }

  const dismissMessage = useCallback(
    () => setState((current) => ({ ...current, message: null })),
    [],
  )

  return {
    ...state,
    issues,
    addFiles: (files) => applySelection(addFilesToSelection(state, files)),
    replaceFile: (slot, replacement) => {
      const selection = replaceSelectedFile(state, slot, replacement)
      if (selection.message === null) applySelection(selection)
      else update({ message: selection.message })
    },
    removeFile,
    submit: () => void ingest(state.files),
    restart,
    dismissMessage,
  }
}
